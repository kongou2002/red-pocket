// Package relay decides which JSON-RPC calls the API forwards for the app. The API holds no funds on mainnet: it only
// forwards reads and already-signed Red Pocket transactions. Everything else is refused.
package relay

import (
	"encoding/base64"
	"errors"
	"fmt"
	"net"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/gagliardetto/solana-go"
)

// MaxTxBytes is Solana's packet limit for a serialized transaction.
const MaxTxBytes = 1232

// MemoPrefix every relayed transaction must carry (gifts: "redpocket:v1 …", kit: "redpocket:nonces"/"redpocket:close",
// devnet funding: "redpocket:setup").
const MemoPrefix = "redpocket:"

var (
	computeBudget = solana.MustPublicKeyFromBase58("ComputeBudget111111111111111111111111111111")
	// AllowedPrograms are the only programs a relayed transaction may call.
	AllowedPrograms = map[solana.PublicKey]string{
		solana.SystemProgramID:                    "system",
		solana.TokenProgramID:                     "token",
		solana.SPLAssociatedTokenAccountProgramID: "associated-token",
		solana.MemoProgramID:                      "memo",
		computeBudget:                             "compute-budget",
	}
)

// ReadMethods may be proxied as-is. sendTransaction is handled by ValidateTx.
var ReadMethods = map[string]bool{
	"getHealth": true, "getLatestBlockhash": true, "isBlockhashValid": true, "getBalance": true, "getAccountInfo": true,
	"getMultipleAccounts": true, "getTokenAccountsByOwner": true, "getTokenAccountBalance": true,
	"getSignatureStatuses": true, "getMinimumBalanceForRentExemption": true, "getFeeForMessage": true,
	"getSlot": true, "getBlockHeight": true, "getVersion": true, "getGenesisHash": true, "getEpochInfo": true,
}

// ValidateTx checks a base64-serialized transaction (what web3.js sends) before it is relayed. extra programs are
// allowed on top of AllowedPrograms (the devnet test-USDC faucet on devnet only).
func ValidateTx(encoded string, extra ...solana.PublicKey) (*solana.Transaction, error) {
	raw, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return nil, errors.New("transaction must be base64")
	}
	if len(raw) > MaxTxBytes {
		return nil, fmt.Errorf("transaction is %d bytes, max %d", len(raw), MaxTxBytes)
	}
	tx, err := solana.TransactionFromBytes(raw)
	if err != nil {
		return nil, fmt.Errorf("undecodable transaction: %w", err)
	}
	if tx.Message.IsVersioned() && tx.Message.NumLookups() > 0 {
		return nil, errors.New("address lookup tables are not allowed")
	}
	if tx.Message.Header.NumRequiredSignatures == 0 || len(tx.Signatures) != int(tx.Message.Header.NumRequiredSignatures) {
		return nil, errors.New("transaction is not signed")
	}
	for _, s := range tx.Signatures {
		if s.IsZero() {
			return nil, errors.New("transaction is missing a signature")
		}
	}
	keys := tx.Message.AccountKeys
	hasMemo := false
	for i, ix := range tx.Message.Instructions {
		if int(ix.ProgramIDIndex) >= len(keys) {
			return nil, fmt.Errorf("instruction %d: bad program index", i)
		}
		prog := keys[ix.ProgramIDIndex]
		if _, ok := AllowedPrograms[prog]; !ok && !slices.Contains(extra, prog) {
			return nil, fmt.Errorf("instruction %d calls %s, which is not allowed", i, prog)
		}
		if prog.Equals(solana.MemoProgramID) && strings.HasPrefix(string(ix.Data), MemoPrefix) {
			hasMemo = true
		}
	}
	if !hasMemo {
		return nil, errors.New("not a Red Pocket transaction (missing redpocket: memo)")
	}
	if err := tx.VerifySignatures(); err != nil {
		return nil, fmt.Errorf("bad signature: %w", err)
	}
	return tx, nil
}

// Limiter is a fixed-window per-key rate limiter.
type Limiter struct {
	Max    int
	Window time.Duration
	mu     sync.Mutex
	seen   map[string]*window
}

type window struct {
	start time.Time
	n     int
}

// NewLimiter allows max events per window per key.
func NewLimiter(max int, w time.Duration) *Limiter {
	return &Limiter{Max: max, Window: w, seen: map[string]*window{}}
}

// Allow records one event for key and reports whether it is within the limit.
func (l *Limiter) Allow(key string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	w := l.seen[key]
	if w == nil || now.Sub(w.start) >= l.Window {
		if len(l.seen) > 10000 { // bound memory
			l.seen = map[string]*window{}
		}
		l.seen[key] = &window{start: now, n: 1}
		return true
	}
	w.n++
	return w.n <= l.Max
}

// ClientIP is the caller's address; behind a local reverse proxy (Caddy) it uses the first X-Forwarded-For hop.
func ClientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	if ip := net.ParseIP(host); ip != nil && ip.IsLoopback() {
		if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
			return strings.TrimSpace(strings.Split(xff, ",")[0])
		}
	}
	return host
}
