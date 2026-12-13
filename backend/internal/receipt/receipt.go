// Package receipt signs settlement attestations: the API looked up a transaction signature on the chain itself
// and signs what it saw with the passport key, under its own domain tag so a receipt can never pass as a price
// snapshot (or the other way round). Phones treat a relayed receipt as "settled" only with a valid attestation.
package receipt

import (
	"context"
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"errors"
	"time"

	"github.com/gagliardetto/solana-go"
	"github.com/gagliardetto/solana-go/rpc"
)

// Domain separates receipt bodies from passport bodies.
const Domain = "redpocket:receipt:v1"

// Body is the signed content. Field order is fixed (struct order), so the JSON is deterministic.
type Body struct {
	T       string `json:"t"`
	Cluster string `json:"cluster"`
	Sig     string `json:"sig"`
	Slot    uint64 `json:"slot"`
	Status  string `json:"status"` // "confirmed" | "failed"
	Err     string `json:"err,omitempty"`
	At      int64  `json:"at"`
}

// Signed matches the passport envelope: body string, base64 ed25519 signature, base58 signer.
type Signed struct {
	Body   string `json:"body"`
	Sig    string `json:"sig"`
	Signer string `json:"signer"`
}

// Status is what the chain says about one signature.
type Status struct {
	Found  bool
	Slot   uint64
	Landed bool // confirmed or finalized
	Err    string
}

// ErrNotFound means the chain has no (confirmed) record of the signature yet: nothing is signed.
var ErrNotFound = errors.New("transaction not found or not confirmed yet")

// Lookup asks an RPC node for one signature status (searching history).
func Lookup(ctx context.Context, c *rpc.Client, sig solana.Signature) (Status, error) {
	r, err := c.GetSignatureStatuses(ctx, true, sig)
	if err != nil {
		return Status{}, err
	}
	if r == nil || len(r.Value) == 0 || r.Value[0] == nil {
		return Status{}, nil
	}
	v := r.Value[0]
	st := Status{Found: true, Slot: v.Slot, Landed: v.ConfirmationStatus == rpc.ConfirmationStatusConfirmed || v.ConfirmationStatus == rpc.ConfirmationStatusFinalized}
	if v.Err != nil {
		b, _ := json.Marshal(v.Err)
		st.Err = string(b)
	}
	return st, nil
}

// Attest signs what the chain reported. Only landed transactions get an attestation.
func Attest(key ed25519.PrivateKey, cluster, sig string, st Status, now time.Time) (*Signed, error) {
	if !st.Found || !st.Landed {
		return nil, ErrNotFound
	}
	b := Body{T: Domain, Cluster: cluster, Sig: sig, Slot: st.Slot, Status: "confirmed", At: now.Unix()}
	if st.Err != "" {
		b.Status, b.Err = "failed", st.Err
	}
	raw, err := json.Marshal(b)
	if err != nil {
		return nil, err
	}
	pub := key.Public().(ed25519.PublicKey)
	return &Signed{Body: string(raw), Sig: base64.StdEncoding.EncodeToString(ed25519.Sign(key, raw)), Signer: solana.PublicKeyFromBytes(pub).String()}, nil
}
