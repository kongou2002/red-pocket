package receipt

import (
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func TestAttestSignsOnlyLandedTransactions(t *testing.T) {
	key := ed25519.NewKeyFromSeed(make([]byte, 32))
	if _, err := Attest(key, "devnet", "sig1", Status{Found: true, Landed: false}, time.Unix(1, 0)); err != ErrNotFound {
		t.Fatal("unconfirmed must not be attested")
	}
	if _, err := Attest(key, "devnet", "sig1", Status{}, time.Unix(1, 0)); err != ErrNotFound {
		t.Fatal("missing must not be attested")
	}
	s, err := Attest(key, "devnet", "sig1", Status{Found: true, Landed: true, Slot: 42}, time.Unix(7, 0))
	if err != nil {
		t.Fatal(err)
	}
	if s.Body != `{"t":"redpocket:receipt:v1","cluster":"devnet","sig":"sig1","slot":42,"status":"confirmed","at":7}` {
		t.Fatalf("body %s", s.Body)
	}
	sig, _ := base64.StdEncoding.DecodeString(s.Sig)
	if !ed25519.Verify(key.Public().(ed25519.PublicKey), []byte(s.Body), sig) {
		t.Fatal("signature does not verify")
	}
	f, _ := Attest(key, "devnet", "sig2", Status{Found: true, Landed: true, Slot: 9, Err: `{"InstructionError":[0,"x"]}`}, time.Unix(7, 0))
	var b Body
	_ = json.Unmarshal([]byte(f.Body), &b)
	if b.Status != "failed" || !strings.Contains(b.Err, "InstructionError") || b.T != Domain {
		t.Fatalf("failed body %+v", b)
	}
}
