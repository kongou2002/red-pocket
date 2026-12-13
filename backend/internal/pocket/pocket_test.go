package pocket

import (
	"bytes"
	"crypto/ed25519"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gagliardetto/solana-go"
)

type key struct {
	id   string
	priv ed25519.PrivateKey
}

func newKey(t *testing.T) key {
	pub, priv, err := ed25519.GenerateKey(nil)
	if err != nil {
		t.Fatal(err)
	}
	return key{solana.PublicKeyFromBytes(pub).String(), priv}
}

func (k key) sign(msg string) string { return hex.EncodeToString(ed25519.Sign(k.priv, []byte(msg))) }

func wallet(t *testing.T) string { return newKey(t).id }

func newStore(t *testing.T, perDevice, perIP int) *Store {
	s, err := Open(t.TempDir(), perDevice, perIP, 10)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func register(t *testing.T, s *Store, k key, n int) {
	ts := time.Now().Unix()
	_, err := s.Register("198.51.100.1", RegisterReq{ID: k.id, Cluster: "devnet", Host: "Lan", Symbol: "BONK", TotalUSD: 20, N: n, Split: "lucky", TS: ts, Sig: k.sign(RegisterMessage(k.id, "devnet", n, ts))})
	if err != nil {
		t.Fatal(err)
	}
}

func TestRegisterNeedsThePocketKey(t *testing.T) {
	s := newStore(t, 5, 20)
	k, other := newKey(t), newKey(t)
	ts := time.Now().Unix()
	_, err := s.Register("ip", RegisterReq{ID: k.id, Cluster: "devnet", Host: "Lan", Symbol: "BONK", TotalUSD: 20, N: 5, Split: "lucky", TS: ts, Sig: other.sign(RegisterMessage(k.id, "devnet", 5, ts))})
	if err == nil || !strings.Contains(err.Error(), "pocket key") {
		t.Fatalf("want signature error, got %v", err)
	}
	old := time.Now().Add(-time.Hour).Unix()
	_, err = s.Register("ip", RegisterReq{ID: k.id, Cluster: "devnet", Host: "Lan", Symbol: "BONK", TotalUSD: 20, N: 5, Split: "lucky", TS: old, Sig: k.sign(RegisterMessage(k.id, "devnet", 5, old))})
	if err == nil || !strings.Contains(err.Error(), "stale") {
		t.Fatalf("want stale error, got %v", err)
	}
	_, err = s.Register("ip", RegisterReq{ID: k.id, Cluster: "devnet", Host: "Lan", Symbol: "BONK", TotalUSD: 500, N: 5, Split: "lucky", TS: ts, Sig: k.sign(RegisterMessage(k.id, "devnet", 5, ts))})
	if err == nil {
		t.Fatal("over the $100 cap must be refused")
	}
}

func TestSlotsAreLimitedAndClaimsIdempotent(t *testing.T) {
	s := newStore(t, 5, 20)
	k := newKey(t)
	register(t, s, k, 3)
	w1 := wallet(t)
	c1, err := s.Claim("ip1", k.id, ClaimReq{Wallet: w1, Name: "Bao", Entropy: "a1b2c3d4", Device: "device-aaaa"})
	if err != nil || c1.Slot != 0 || c1.Status != "queued" {
		t.Fatalf("claim1 %+v %v", c1, err)
	}
	again, err := s.Claim("ip1", k.id, ClaimReq{Wallet: w1, Name: "Bao", Entropy: "00000000", Device: "device-aaaa"})
	if err != nil || again.Slot != c1.Slot || again.Entropy != c1.Entropy {
		t.Fatal("same wallet must get the same claim back")
	}
	// same device, different wallet: still the first claim (one share per device)
	sameDev, _ := s.Claim("ip1", k.id, ClaimReq{Wallet: wallet(t), Name: "Bao2", Entropy: "a1b2c3d4", Device: "device-aaaa"})
	if sameDev == nil || sameDev.Wallet != w1 {
		t.Fatal("one claim per device per pocket")
	}
	if _, err := s.Claim("ip2", k.id, ClaimReq{Wallet: wallet(t), Name: "Chi", Entropy: "a1b2c3d4", Device: "device-bbbb"}); err != nil {
		t.Fatal(err)
	}
	// host gave one share nearby: no slot left for a third link claim
	ts := time.Now().Unix()
	if _, err := s.Host(k.id, HostReq{TS: ts, Sig: k.sign(HostMessage(k.id, ts)), Taken: 1, Open: true}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Claim("ip3", k.id, ClaimReq{Wallet: wallet(t), Name: "Dan", Entropy: "a1b2c3d4", Device: "device-cccc"}); err == nil || !strings.Contains(err.Error(), "empty") {
		t.Fatalf("want empty, got %v", err)
	}
	p, _ := s.Get(k.id)
	if p.SlotsLeft != 0 {
		t.Fatalf("public view %+v", p)
	}
}

func TestClaimRateLimitsPerDeviceAndIP(t *testing.T) {
	s := newStore(t, 2, 3)
	var pockets []key
	for i := 0; i < 5; i++ {
		k := newKey(t)
		register(t, s, k, 6)
		pockets = append(pockets, k)
	}
	// one device across pockets: 2 per hour
	for i := 0; i < 3; i++ {
		_, err := s.Claim("10.0.0."+string(rune('1'+i)), pockets[i].id, ClaimReq{Wallet: wallet(t), Name: "x", Entropy: "a1b2c3d4", Device: "same-device"})
		if i < 2 && err != nil {
			t.Fatalf("claim %d: %v", i, err)
		}
		if i == 2 && (err == nil || !strings.Contains(err.Error(), "too many")) {
			t.Fatalf("device limit not applied: %v", err)
		}
	}
	// one IP across devices: 3 per hour
	var last error
	for i := 0; i < 4; i++ {
		_, last = s.Claim("203.0.113.9", pockets[4].id, ClaimReq{Wallet: wallet(t), Name: "x", Entropy: "a1b2c3d4", Device: "dev-ip-" + string(rune('a'+i)) + "xxxx"})
	}
	if last == nil || !strings.Contains(last.Error(), "too many") {
		t.Fatalf("ip limit not applied: %v", last)
	}
}

func TestHostReportsPayouts(t *testing.T) {
	s := newStore(t, 5, 20)
	k := newKey(t)
	register(t, s, k, 3)
	w := wallet(t)
	if _, err := s.Claim("ip", k.id, ClaimReq{Wallet: w, Name: "Bao", Entropy: "a1b2c3d4", Device: "device-aaaa"}); err != nil {
		t.Fatal(err)
	}
	ts := time.Now().Unix()
	// a stranger cannot poll or mark claims paid
	if _, err := s.Host(k.id, HostReq{TS: ts, Sig: newKey(t).sign(HostMessage(k.id, ts)), Open: true}); err == nil {
		t.Fatal("host poll must be signed by the pocket key")
	}
	resp, err := s.Host(k.id, HostReq{TS: ts, Sig: k.sign(HostMessage(k.id, ts)), Open: true})
	if err != nil || len(resp.Queued) != 1 || resp.Queued[0].Entropy != "a1b2c3d4" {
		t.Fatalf("queued %+v %v", resp, err)
	}
	sig := strings.Repeat("3", 88)
	resp, err = s.Host(k.id, HostReq{TS: ts, Sig: k.sign(HostMessage(k.id, ts)), Open: true, Paid: []Report{{Wallet: w, Sig: sig, USD: 4.2}}})
	if err != nil || len(resp.Queued) != 0 {
		t.Fatalf("after paid %+v %v", resp, err)
	}
	c, _ := s.ClaimStatus(k.id, w)
	if c.Status != "paid" || c.Sig != sig || c.USD != 4.2 {
		t.Fatalf("claim %+v", c)
	}
}

func TestPersistsAcrossRestart(t *testing.T) {
	dir := t.TempDir()
	s, _ := Open(dir, 5, 20, 10)
	k := newKey(t)
	register(t, s, k, 3)
	s2, err := Open(dir, 5, 20, 10)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s2.Get(k.id); err != nil {
		t.Fatal("pocket lost on restart")
	}
}

func TestHTTPRoutesAndLanding(t *testing.T) {
	s := newStore(t, 5, 20)
	mux := http.NewServeMux()
	Routes(mux, s)
	k := newKey(t)
	ts := time.Now().Unix()
	body, _ := json.Marshal(RegisterReq{ID: k.id, Cluster: "devnet", Host: "Lan <b>", Symbol: "BONK", TotalUSD: 20, N: 5, Split: "lucky", TS: ts, Sig: k.sign(RegisterMessage(k.id, "devnet", 5, ts))})
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest("POST", "/api/pocket", bytes.NewReader(body)))
	if rec.Code != 200 {
		t.Fatalf("register %d %s", rec.Code, rec.Body)
	}
	cw := wallet(t)
	cb, _ := json.Marshal(ClaimReq{Wallet: cw, Name: "Bao", Entropy: "a1b2c3d4"})
	req := httptest.NewRequest("POST", "/api/pocket/"+k.id+"/claim", bytes.NewReader(cb))
	req.Header.Set("X-Device", "device-from-header")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != 200 {
		t.Fatalf("claim %d %s", rec.Code, rec.Body)
	}
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest("GET", "/p/"+k.id, nil))
	html := rec.Body.String()
	if rec.Code != 200 || !strings.Contains(html, "sent you a lucky pocket") || !strings.Contains(html, "4 of 5 left") || strings.Contains(html, "<b>") {
		t.Fatalf("landing %d %s", rec.Code, html)
	}
	if !strings.Contains(html, "redpocket://pocket/"+k.id) {
		t.Fatal("landing must deep-link into the app")
	}
	// privacy: nobody with the link sees who claimed (names or wallets), only the count
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest("GET", "/api/pocket/"+k.id, nil))
	pub := rec.Body.String()
	for _, body := range []string{html, pub} {
		if strings.Contains(body, "Bao") || strings.Contains(body, "claims") || strings.Contains(body, "wallet") || strings.Contains(body, cw) {
			t.Fatalf("public view leaks a claimant: %s", body)
		}
	}
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest("GET", "/api/pocket/"+k.id+"/claim/"+cw, nil))
	if rec.Code != 200 || strings.Contains(rec.Body.String(), "Bao") || strings.Contains(rec.Body.String(), "a1b2c3d4") {
		t.Fatalf("claim status leaks name/entropy: %d %s", rec.Code, rec.Body)
	}
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest("GET", "/api/pocket/not-a-key", nil))
	if rec.Code != 400 {
		t.Fatalf("bad id %d", rec.Code)
	}
}

func TestEndedPocketStaysEnded(t *testing.T) {
	s := newStore(t, 5, 20)
	k := newKey(t)
	register(t, s, k, 3)
	ts := time.Now().Unix()
	if _, err := s.Host(k.id, HostReq{TS: ts, Sig: k.sign(HostMessage(k.id, ts)), Open: false}); err != nil {
		t.Fatal(err)
	}
	register(t, s, k, 3) // a late re-register must not reopen it
	if _, err := s.Claim("ip", k.id, ClaimReq{Wallet: wallet(t), Name: "x", Entropy: "a1b2c3d4", Device: "device-zzzz"}); err == nil || !strings.Contains(err.Error(), "empty") {
		t.Fatalf("ended pocket accepted a claim: %v", err)
	}
}
