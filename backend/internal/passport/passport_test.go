package passport

import (
	"context"
	"crypto/ed25519"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"os"
	"strings"
	"testing"
	"time"

	"redpocket/backend/internal/coingecko"
)

type golden struct {
	FetchedAt   int64             `json:"fetchedAt"`
	TestSeedHex string            `json:"testSeedHex"`
	Signer      string            `json:"signer"`
	Body        string            `json:"body"`
	Sig         string            `json:"sig"`
	Minis       map[string]Signed `json:"minis"`
}

func loadGolden(t *testing.T) (golden, *Issuer) {
	t.Helper()
	raw, err := os.ReadFile("../../testdata/passport_golden.json")
	if err != nil {
		t.Fatal(err)
	}
	var g golden
	if err := json.Unmarshal(raw, &g); err != nil {
		t.Fatal(err)
	}
	seed, _ := hex.DecodeString(g.TestSeedHex)
	is := &Issuer{CG: coingecko.Replay{Dir: "../../testdata/coingecko"}, Key: ed25519.NewKeyFromSeed(seed), Tokens: GiftTokens[:2], Now: func() time.Time { return time.Unix(g.FetchedAt, 0) }}
	return g, is
}

// Parity: the Go signer reproduces the original JS signer byte for byte on recorded CoinGecko responses.
// testdata/ was captured from the JS signer (server/passport.mjs, scripts/golden-capture.mjs at commit 086a665)
// with fetchedAt=1797105600 and the public test seed 0x01..0x20; the JS backend was then removed.
func TestGoldenParityWithJS(t *testing.T) {
	g, is := loadGolden(t)
	s, err := is.Build(context.Background(), g.FetchedAt)
	if err != nil {
		t.Fatal(err)
	}
	if s.Signer != g.Signer {
		t.Fatalf("signer %s != %s", s.Signer, g.Signer)
	}
	if s.Body != g.Body {
		t.Fatalf("body differs\n go: %s\n js: %s", s.Body, g.Body)
	}
	if s.Sig != g.Sig {
		t.Fatalf("signature differs")
	}
	for sym, m := range g.Minis {
		if s.Minis[sym].Body != m.Body || s.Minis[sym].Sig != m.Sig {
			t.Fatalf("mini %s differs", sym)
		}
	}
}

// Negative control: a different fetchedAt or a tampered body must not verify against the golden signature.
func TestGoldenNegativeControl(t *testing.T) {
	g, is := loadGolden(t)
	s, err := is.Build(context.Background(), g.FetchedAt+1)
	if err != nil {
		t.Fatal(err)
	}
	if s.Body == g.Body || s.Sig == g.Sig {
		t.Fatal("different fetchedAt produced the golden body/signature")
	}
	sig, _ := base64.StdEncoding.DecodeString(g.Sig)
	pub := is.Key.Public().(ed25519.PublicKey)
	if !ed25519.Verify(pub, []byte(g.Body), sig) {
		t.Fatal("golden signature should verify")
	}
	if ed25519.Verify(pub, []byte(strings.Replace(g.Body, `"usd":1`, `"usd":2`, 1)), sig) {
		t.Fatal("tampered body verified")
	}
}
