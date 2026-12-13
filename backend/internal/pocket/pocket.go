// Package pocket hands out lucky-pocket slots to people who open an invite link (they are not near the host).
//
// The API never holds a key or money. The host's phone owns the pocket key: it registers the pocket (signed with
// the pocket key), then polls for queued claims, signs each payout itself and reports the signature back. Joiners
// only learn their payout signature, which they (or anyone) can check on chain.
//
// Abuse limits: one claim per wallet and per device per pocket, plus claim rate limits per device and per IP.
package pocket

import (
	"crypto/ed25519"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/gagliardetto/solana-go"

	"redpocket/backend/internal/relay"
)

const (
	MaxPeople    = 6
	MaxTotalUSD  = 100
	clockSkew    = 5 * time.Minute
	pocketTTL    = 7 * 24 * time.Hour
	maxPockets   = 5000
	maxNameRunes = 24
)

var (
	hex8     = regexp.MustCompile(`^[0-9a-f]{8}$`)
	deviceRe = regexp.MustCompile(`^[A-Za-z0-9_-]{8,64}$`)
	symbolRe = regexp.MustCompile(`^[A-Z0-9]{2,10}$`)
)

type Claim struct {
	Wallet  string    `json:"wallet"`
	Name    string    `json:"name"`
	Entropy string    `json:"entropy"`
	Device  string    `json:"-"`
	Slot    int       `json:"slot"`
	Status  string    `json:"status"` // queued | paid | refused
	Sig     string    `json:"sig,omitempty"`
	USD     float64   `json:"usd,omitempty"`
	Reason  string    `json:"reason,omitempty"`
	At      time.Time `json:"at"`
	// DeviceHash keeps per-device uniqueness across restarts without storing the raw id.
	DeviceHash string `json:"deviceHash,omitempty"`
}

type Pocket struct {
	ID       string    `json:"id"`
	Cluster  string    `json:"cluster"`
	Host     string    `json:"host"`
	Symbol   string    `json:"symbol"`
	TotalUSD float64   `json:"totalUsd"`
	N        int       `json:"n"`
	Split    string    `json:"split"`
	Taken    int       `json:"taken"` // shares the host gave out nearby (reported by the host)
	Open     bool      `json:"open"`
	Created  time.Time `json:"created"`
	HostSeen time.Time `json:"hostSeen"`
	Claims   []*Claim  `json:"claims"`
}

type Store struct {
	path      string
	mu        sync.Mutex
	pockets   map[string]*Pocket
	byDevice  *relay.Limiter
	byIP      *relay.Limiter
	registers *relay.Limiter
	Now       func() time.Time
}

// Open loads dataDir/pockets.json. Limits: claims per device and per IP per hour, registrations per IP per hour.
func Open(dataDir string, claimsPerDevice, claimsPerIP, registersPerIP int) (*Store, error) {
	s := &Store{
		path:      filepath.Join(dataDir, "pockets.json"),
		pockets:   map[string]*Pocket{},
		byDevice:  relay.NewLimiter(claimsPerDevice, time.Hour),
		byIP:      relay.NewLimiter(claimsPerIP, time.Hour),
		registers: relay.NewLimiter(registersPerIP, time.Hour),
		Now:       time.Now,
	}
	b, err := os.ReadFile(s.path)
	if err == nil {
		if err := json.Unmarshal(b, &s.pockets); err != nil {
			return nil, fmt.Errorf("pockets.json: %w", err)
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}
	return s, nil
}

func (s *Store) saveLocked() {
	now := s.Now()
	for id, p := range s.pockets {
		if now.Sub(p.Created) > pocketTTL {
			delete(s.pockets, id)
		}
	}
	b, _ := json.Marshal(s.pockets)
	tmp := s.path + ".tmp"
	if os.WriteFile(tmp, b, 0o600) == nil {
		_ = os.Rename(tmp, s.path)
	}
}

type Err struct {
	Status int
	Msg    string
}

func (e Err) Error() string { return e.Msg }

func bad(msg string) error       { return Err{http.StatusBadRequest, msg} }
func forbidden(msg string) error { return Err{http.StatusForbidden, msg} }

func cleanName(n string) string {
	n = strings.TrimSpace(strings.Map(func(r rune) rune {
		if r < 32 || r == 127 {
			return -1
		}
		return r
	}, n))
	if r := []rune(n); len(r) > maxNameRunes {
		n = string(r[:maxNameRunes])
	}
	if n == "" {
		n = "Someone"
	}
	return n
}

func pubkey(s string) (ed25519.PublicKey, error) {
	pk, err := solana.PublicKeyFromBase58(s)
	if err != nil {
		return nil, bad("invalid address")
	}
	return ed25519.PublicKey(pk[:]), nil
}

// verify checks an ed25519 signature (hex) by the pocket key over msg, and that ts is fresh.
func (s *Store) verify(id string, ts int64, sigHex, msg string) error {
	if d := s.Now().Sub(time.Unix(ts, 0)); d > clockSkew || d < -clockSkew {
		return forbidden("stale request: check the phone clock")
	}
	pk, err := pubkey(id)
	if err != nil {
		return err
	}
	sig, err := hex.DecodeString(sigHex)
	if err != nil || len(sig) != ed25519.SignatureSize || !ed25519.Verify(pk, []byte(msg), sig) {
		return forbidden("not signed by the pocket key")
	}
	return nil
}

func RegisterMessage(id, cluster string, n int, ts int64) string {
	return fmt.Sprintf("redpocket:pocket-register:v1:%s:%s:%d:%d", id, cluster, n, ts)
}

func HostMessage(id string, ts int64) string {
	return fmt.Sprintf("redpocket:pocket-host:v1:%s:%d", id, ts)
}

type RegisterReq struct {
	ID       string  `json:"id"`
	Cluster  string  `json:"cluster"`
	Host     string  `json:"host"`
	Symbol   string  `json:"symbol"`
	TotalUSD float64 `json:"totalUsd"`
	N        int     `json:"n"`
	Split    string  `json:"split"`
	Taken    int     `json:"taken"`
	TS       int64   `json:"ts"`
	Sig      string  `json:"sig"`
}

func (s *Store) Register(ip string, q RegisterReq) (*Public, error) {
	if q.Cluster != "devnet" && q.Cluster != "mainnet-beta" {
		return nil, bad("unknown cluster")
	}
	if q.N < 2 || q.N > MaxPeople || q.Taken < 0 || q.Taken > q.N {
		return nil, bad("bad pocket size")
	}
	if !(q.TotalUSD > 0 && q.TotalUSD <= MaxTotalUSD) || !symbolRe.MatchString(q.Symbol) {
		return nil, bad("bad pocket value")
	}
	if q.Split != "lucky" && q.Split != "equal" {
		return nil, bad("bad split")
	}
	if err := s.verify(q.ID, q.TS, q.Sig, RegisterMessage(q.ID, q.Cluster, q.N, q.TS)); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if p, ok := s.pockets[q.ID]; ok { // re-register = refresh (idempotent)
		p.HostSeen = s.Now() // an ended pocket stays ended (only the signed host poll can reopen it)
		if q.Taken > p.Taken {
			p.Taken = q.Taken
		}
		s.saveLocked()
		return p.public(), nil
	}
	if !s.registers.Allow(ip) {
		return nil, Err{http.StatusTooManyRequests, "too many pockets from this network, try later"}
	}
	if len(s.pockets) >= maxPockets {
		return nil, Err{http.StatusServiceUnavailable, "pocket service is full, try later"}
	}
	p := &Pocket{ID: q.ID, Cluster: q.Cluster, Host: cleanName(q.Host), Symbol: q.Symbol, TotalUSD: q.TotalUSD, N: q.N, Split: q.Split, Taken: q.Taken, Open: true, Created: s.Now(), HostSeen: s.Now()}
	s.pockets[q.ID] = p
	s.saveLocked()
	return p.public(), nil
}

type PublicClaim struct {
	Name   string  `json:"name"`
	Status string  `json:"status"`
	USD    float64 `json:"usd,omitempty"`
}

type Public struct {
	ID         string        `json:"id"`
	Cluster    string        `json:"cluster"`
	Host       string        `json:"host"`
	Symbol     string        `json:"symbol"`
	TotalUSD   float64       `json:"totalUsd"`
	N          int           `json:"n"`
	Split      string        `json:"split"`
	SlotsLeft  int           `json:"slotsLeft"`
	Open       bool          `json:"open"`
	HostOnline bool          `json:"hostOnline"`
	Claims     []PublicClaim `json:"claims"`
}

func (p *Pocket) left() int {
	used := p.Taken
	for _, c := range p.Claims {
		if c.Status != "refused" {
			used++
		}
	}
	if used > p.N {
		return 0
	}
	return p.N - used
}

func (p *Pocket) public() *Public {
	out := &Public{ID: p.ID, Cluster: p.Cluster, Host: p.Host, Symbol: p.Symbol, TotalUSD: p.TotalUSD, N: p.N, Split: p.Split, SlotsLeft: p.left(), Open: p.Open,
		HostOnline: time.Since(p.HostSeen) < 2*time.Minute, Claims: []PublicClaim{}}
	for _, c := range p.Claims {
		if c.Status != "refused" {
			out.Claims = append(out.Claims, PublicClaim{Name: c.Name, Status: c.Status, USD: c.USD})
		}
	}
	return out
}

func (s *Store) Get(id string) (*Public, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	p, ok := s.pockets[id]
	if !ok {
		return nil, Err{http.StatusNotFound, "no such pocket"}
	}
	return p.public(), nil
}

type ClaimReq struct {
	Wallet  string `json:"wallet"`
	Name    string `json:"name"`
	Entropy string `json:"entropy"`
	Device  string `json:"device"`
}

func deviceHash(id, device string) string {
	h := sha256Hex(id + ":" + device)
	return h[:16]
}

// Claim queues a slot for wallet. Limits are applied before any state changes.
func (s *Store) Claim(ip, id string, q ClaimReq) (*Claim, error) {
	if _, err := pubkey(q.Wallet); err != nil {
		return nil, bad("invalid wallet address")
	}
	if !hex8.MatchString(q.Entropy) {
		return nil, bad("invalid entropy")
	}
	if !deviceRe.MatchString(q.Device) {
		return nil, bad("invalid device id")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	p, ok := s.pockets[id]
	if !ok {
		return nil, Err{http.StatusNotFound, "no such pocket"}
	}
	dh := deviceHash(id, q.Device)
	for _, c := range p.Claims {
		if c.Wallet == q.Wallet || c.DeviceHash == dh {
			return c.view(), nil // idempotent: the same person asking again gets their claim back
		}
	}
	if q.Wallet == p.ID {
		return nil, bad("that is the pocket itself")
	}
	if !p.Open || p.left() == 0 {
		return nil, Err{http.StatusConflict, "this pocket is empty"}
	}
	if !s.byDevice.Allow(q.Device) || !s.byIP.Allow(ip) {
		return nil, Err{http.StatusTooManyRequests, "too many claims, try again later"}
	}
	c := &Claim{Wallet: q.Wallet, Name: cleanName(q.Name), Entropy: q.Entropy, DeviceHash: dh, Slot: len(p.Claims) + p.Taken, Status: "queued", At: s.Now()}
	p.Claims = append(p.Claims, c)
	s.saveLocked()
	return c.view(), nil
}

func (s *Store) ClaimStatus(id, wallet string) (*Claim, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	p, ok := s.pockets[id]
	if !ok {
		return nil, Err{http.StatusNotFound, "no such pocket"}
	}
	for _, c := range p.Claims {
		if c.Wallet == wallet {
			return c.view(), nil
		}
	}
	return nil, Err{http.StatusNotFound, "no claim for this wallet"}
}

type Report struct {
	Wallet string  `json:"wallet"`
	Sig    string  `json:"sig,omitempty"`
	USD    float64 `json:"usd,omitempty"`
	Reason string  `json:"reason,omitempty"`
}

type HostReq struct {
	TS      int64    `json:"ts"`
	Sig     string   `json:"sig"`
	Taken   int      `json:"taken"`
	Open    bool     `json:"open"`
	Paid    []Report `json:"paid"`
	Refused []Report `json:"refused"`
}

type HostResp struct {
	Queued []*Claim `json:"queued"`
	Pocket *Public  `json:"pocket"`
}

var sigRe = regexp.MustCompile(`^[1-9A-HJ-NP-Za-km-z]{64,90}$`)

// Host is the host phone's poll: report payouts it signed, get the claims still waiting.
func (s *Store) Host(id string, q HostReq) (*HostResp, error) {
	if err := s.verify(id, q.TS, q.Sig, HostMessage(id, q.TS)); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	p, ok := s.pockets[id]
	if !ok {
		return nil, Err{http.StatusNotFound, "no such pocket"}
	}
	p.HostSeen = s.Now()
	p.Open = q.Open
	if q.Taken >= p.Taken && q.Taken <= p.N {
		p.Taken = q.Taken
	}
	byWallet := map[string]*Claim{}
	for _, c := range p.Claims {
		byWallet[c.Wallet] = c
	}
	for _, r := range q.Paid {
		if c := byWallet[r.Wallet]; c != nil && c.Status == "queued" && sigRe.MatchString(r.Sig) && r.USD >= 0 && r.USD <= MaxTotalUSD {
			c.Status, c.Sig, c.USD = "paid", r.Sig, r.USD
		}
	}
	for _, r := range q.Refused {
		if c := byWallet[r.Wallet]; c != nil && c.Status == "queued" {
			c.Status, c.Reason = "refused", cleanName(r.Reason)
		}
	}
	out := &HostResp{Queued: []*Claim{}, Pocket: p.public()}
	for _, c := range p.Claims {
		if c.Status == "queued" {
			out.Queued = append(out.Queued, c.view())
		}
	}
	sort.Slice(out.Queued, func(i, j int) bool { return out.Queued[i].Slot < out.Queued[j].Slot })
	s.saveLocked()
	return out, nil
}

// view is a copy safe to hand out of the lock, without the device hash.
func (c *Claim) view() *Claim {
	v := *c
	v.DeviceHash = ""
	return &v
}
