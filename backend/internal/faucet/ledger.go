// Package faucet keeps the devnet faucet's limits in a small JSON file so they survive restarts: one grant per
// wallet per cooldown, a few grants per client IP per UTC day, and a daily SOL budget for the whole API.
package faucet

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"time"
)

// Limits for the public devnet faucet.
type Limits struct {
	GrantLamports  uint64        // test SOL per grant
	WalletCooldown time.Duration // one grant per wallet per this long
	IPPerDay       int           // grants per client IP per UTC day
	DailyLamports  uint64        // total test SOL per UTC day
}

type state struct {
	Day         string               `json:"day"` // UTC yyyy-mm-dd the counters below belong to
	SpentToday  uint64               `json:"spentLamportsToday"`
	GrantsToday int                  `json:"grantsToday"`
	IPToday     map[string]int       `json:"ipToday"`
	WalletLast  map[string]time.Time `json:"walletLast"`
	TotalGrants int                  `json:"totalGrants"`
	// Pending holds the one grant transaction each wallet may have outstanding, until it lands or its blockhash
	// expires. A repeat request while it is still valid gets the same transaction back, so a wallet can never hold
	// two valid grant transactions at once.
	Pending map[string]Pending `json:"pending,omitempty"`
}

// Pending is a venue-signed grant transaction handed to a wallet that has not been seen on chain yet.
type Pending struct {
	Sig                  string    `json:"sig"` // the venue's (fee payer's) signature, i.e. the transaction id
	Base64               string    `json:"tx"`
	LastValidBlockHeight uint64    `json:"lastValidBlockHeight"`
	IP                   string    `json:"ip"`
	At                   time.Time `json:"at"`
}

// Ledger is safe for concurrent use.
type Ledger struct {
	Limits Limits
	path   string
	now    func() time.Time
	mu     sync.Mutex
	s      state
}

// Denied explains why a grant was refused and when to retry.
type Denied struct {
	Reason     string
	RetryAfter time.Duration
}

func (d *Denied) Error() string { return d.Reason }

// Open loads (or creates) the ledger at dir/faucet-state.json.
func Open(dir string, l Limits, now func() time.Time) (*Ledger, error) {
	if now == nil {
		now = time.Now
	}
	g := &Ledger{Limits: l, path: filepath.Join(dir, "faucet-state.json"), now: now}
	g.s = state{IPToday: map[string]int{}, WalletLast: map[string]time.Time{}}
	b, err := os.ReadFile(g.path)
	if err == nil {
		if err := json.Unmarshal(b, &g.s); err != nil {
			return nil, fmt.Errorf("faucet state %s: %w", g.path, err)
		}
	} else if !os.IsNotExist(err) {
		return nil, err
	}
	if g.s.IPToday == nil {
		g.s.IPToday = map[string]int{}
	}
	if g.s.WalletLast == nil {
		g.s.WalletLast = map[string]time.Time{}
	}
	if g.s.Pending == nil {
		g.s.Pending = map[string]Pending{}
	}
	return g, nil
}

func (g *Ledger) rollDay(t time.Time) {
	day := t.UTC().Format("2006-01-02")
	if g.s.Day != day {
		g.s.Day, g.s.SpentToday, g.s.GrantsToday, g.s.IPToday = day, 0, 0, map[string]int{}
		for w, last := range g.s.WalletLast { // keep the file small
			if t.Sub(last) > g.Limits.WalletCooldown {
				delete(g.s.WalletLast, w)
			}
		}
		for w, p := range g.s.Pending {
			if t.Sub(p.At) > g.Limits.WalletCooldown {
				delete(g.s.Pending, w)
			}
		}
	}
}

func untilMidnight(t time.Time) time.Duration {
	u := t.UTC()
	return time.Date(u.Year(), u.Month(), u.Day()+1, 0, 0, 0, 0, time.UTC).Sub(u)
}

// Reserve checks every limit and, if all pass, records the grant and persists the ledger.
func (g *Ledger) Reserve(wallet, ip string) error {
	g.mu.Lock()
	defer g.mu.Unlock()
	t := g.now()
	g.rollDay(t)
	if last, ok := g.s.WalletLast[wallet]; ok && t.Sub(last) < g.Limits.WalletCooldown {
		return &Denied{Reason: "This wallet already got test funds. One grant per wallet per day.", RetryAfter: g.Limits.WalletCooldown - t.Sub(last)}
	}
	if g.s.IPToday[ip] >= g.Limits.IPPerDay {
		return &Denied{Reason: "Too many faucet requests from this network today.", RetryAfter: untilMidnight(t)}
	}
	if g.s.SpentToday+g.Limits.GrantLamports > g.Limits.DailyLamports {
		return &Denied{Reason: "Today's free devnet budget is used up. Try again tomorrow (UTC).", RetryAfter: untilMidnight(t)}
	}
	g.s.WalletLast[wallet] = t
	g.s.IPToday[ip]++
	g.s.SpentToday += g.Limits.GrantLamports
	g.s.GrantsToday++
	g.s.TotalGrants++
	return g.save()
}

// Release undoes a reservation when building the transaction failed.
func (g *Ledger) Release(wallet, ip string) {
	g.mu.Lock()
	defer g.mu.Unlock()
	delete(g.s.WalletLast, wallet)
	if g.s.IPToday[ip] > 0 {
		g.s.IPToday[ip]--
	}
	if g.s.SpentToday >= g.Limits.GrantLamports {
		g.s.SpentToday -= g.Limits.GrantLamports
	}
	g.s.GrantsToday--
	g.s.TotalGrants--
	_ = g.save()
}

// PendingFor returns the wallet's outstanding grant transaction, if any.
func (g *Ledger) PendingFor(wallet string) (Pending, bool) {
	g.mu.Lock()
	defer g.mu.Unlock()
	p, ok := g.s.Pending[wallet]
	return p, ok
}

// SetPending records the grant transaction just handed to the wallet (after Reserve succeeded).
func (g *Ledger) SetPending(wallet string, p Pending) {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.s.Pending[wallet] = p
	_ = g.save()
}

// Landed marks the wallet's pending grant as delivered: the cooldown stays.
func (g *Ledger) Landed(wallet string) {
	g.mu.Lock()
	defer g.mu.Unlock()
	delete(g.s.Pending, wallet)
	_ = g.save()
}

// Expired gives the reservation back when the wallet's pending grant never landed and can no longer land (its
// blockhash expired), so a wallet whose signing was too slow is not locked out for a day.
func (g *Ledger) Expired(wallet string) {
	g.mu.Lock()
	p, ok := g.s.Pending[wallet]
	delete(g.s.Pending, wallet)
	g.mu.Unlock()
	if ok {
		g.Release(wallet, p.IP)
	}
}

// Stats is what /api/health shows (no wallets or IPs).
func (g *Ledger) Stats() map[string]any {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.rollDay(g.now())
	return map[string]any{
		"grantSol":       float64(g.Limits.GrantLamports) / 1e9,
		"dailyBudgetSol": float64(g.Limits.DailyLamports) / 1e9,
		"spentTodaySol":  float64(g.s.SpentToday) / 1e9,
		"grantsToday":    g.s.GrantsToday,
		"perIpPerDay":    g.Limits.IPPerDay,
		"walletCooldown": g.Limits.WalletCooldown.String(),
	}
}

func (g *Ledger) save() error {
	b, err := json.MarshalIndent(g.s, "", " ")
	if err != nil {
		return err
	}
	tmp := g.path + ".tmp"
	if err := os.WriteFile(tmp, b, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, g.path)
}
