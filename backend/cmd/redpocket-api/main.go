// redpocket-api: CoinGecko proxy (key stays here) that signs USD price passports, plus devnet setup sponsorship
// (durable nonce accounts + a setup transaction the giver signs through MWA). Stdlib net/http, env-configured.
//
//	COINGECKO_PRO_API_KEY  required, never logged
//	PASSPORT_KEYPAIR       ed25519 signing key (Solana keypair JSON); its public key is pinned in the app
//	VENUE_KEYPAIR          devnet fee payer for setup sponsorship
//	SOLANA_RPC_URL         default https://api.devnet.solana.com
//	PORT                   default 8790 (or LISTEN_ADDR, e.g. 127.0.0.1:8790 behind Caddy)
//	PATH_PREFIX            optional, e.g. /redpocket when served at https://host/redpocket
//	DATA_DIR               where setups.jsonl is appended (default ./data)
//	ENV_FILE               optional .env file to load first (default ../.env when present)
package main

import (
	"bufio"
	"context"
	"crypto/ed25519"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/gagliardetto/solana-go"
	"github.com/gagliardetto/solana-go/rpc"

	"redpocket/backend/internal/coingecko"
	"redpocket/backend/internal/passport"
	"redpocket/backend/internal/venue"
)

const (
	defaultNonces   = 3
	solGrant        = 400_000_000 // 0.4 devnet SOL: gift budget + fees + recipient token-account rent
	setupCooldown   = 120 * time.Second
	maxBody         = 64 << 10
	devnetRPCURL    = "https://api.devnet.solana.com"
)

type httpError struct {
	status int
	msg    string
}

func (e httpError) Error() string { return e.msg }

type server struct {
	issuer   *passport.Issuer
	cg       *coingecko.Client
	venue    *venue.Venue
	dataDir  string
	mu       sync.Mutex
	lastSeen map[string]time.Time
}

func main() {
	loadEnv()
	key := os.Getenv("COINGECKO_PRO_API_KEY")
	if key == "" {
		log.Fatal("COINGECKO_PRO_API_KEY is not set")
	}
	pk, err := venue.LoadKeypair(env("PASSPORT_KEYPAIR", "../.keys/passport.json"))
	if err != nil {
		log.Fatalf("passport key: %v", err)
	}
	vk, err := venue.LoadKeypair(env("VENUE_KEYPAIR", "../.keys/venue.json"))
	if err != nil {
		log.Fatalf("venue key: %v", err)
	}
	cg := coingecko.New(key)
	s := &server{
		issuer:   &passport.Issuer{CG: cg, Key: ed25519.NewKeyFromSeed(pk[:32]), Now: time.Now},
		cg:       cg,
		venue:    &venue.Venue{Key: vk, RPC: rpc.New(env("SOLANA_RPC_URL", devnetRPCURL))},
		dataDir:  env("DATA_DIR", "data"),
		lastSeen: map[string]time.Time{},
	}
	if err := os.MkdirAll(s.dataDir, 0o755); err != nil {
		log.Fatal(err)
	}
	prefix := strings.TrimRight(os.Getenv("PATH_PREFIX"), "/")
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", s.json(s.health))
	mux.HandleFunc("GET /api/passport", s.json(func(r *http.Request) (any, error) { return s.issuer.Get(r.Context()) }))
	mux.HandleFunc("POST /api/setup", s.json(s.setup))
	mux.HandleFunc("GET /api/tokens", s.json(func(*http.Request) (any, error) { return map[string]any{"tokens": passport.GiftTokens}, nil }))
	var h http.Handler = mux
	if prefix != "" {
		h = stripPrefix(prefix, mux)
	}
	addr := env("LISTEN_ADDR", ":"+env("PORT", "8790"))
	log.Printf("redpocket-api on %s%s (venue %s, passport signer %s)", addr, prefix, s.venue.Pubkey(), s.issuer.Pubkey())
	srv := &http.Server{Addr: addr, Handler: cors(logged(h)), ReadHeaderTimeout: 10 * time.Second}
	log.Fatal(srv.ListenAndServe())
}

// stripPrefix serves both /prefix/api/... and /api/... (Caddy may or may not strip the prefix).
func stripPrefix(prefix string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if p, ok := strings.CutPrefix(r.URL.Path, prefix); ok {
			r2 := r.Clone(r.Context())
			r2.URL.Path = p
			next.ServeHTTP(w, r2)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *server) json(fn func(*http.Request) (any, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 90*time.Second)
		defer cancel()
		body, err := fn(r.WithContext(ctx))
		status := http.StatusOK
		if err != nil {
			status = http.StatusInternalServerError
			var he httpError
			if errors.As(err, &he) {
				status = he.status
			}
			body = map[string]string{"error": err.Error()}
		}
		w.Header().Set("content-type", "application/json")
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(body)
	}
}

func (s *server) health(r *http.Request) (any, error) {
	bal, err := s.venue.Balance(r.Context())
	if err != nil {
		return nil, err
	}
	calls := s.cg.Calls()
	if len(calls) > 10 {
		calls = calls[:10]
	}
	return map[string]any{"ok": true, "venue": s.venue.Pubkey().String(), "venueSol": bal, "passportSigner": s.issuer.Pubkey(), "coingeckoCalls": calls}, nil
}

type setupRecord struct {
	At             string   `json:"at"`
	Wallet         string   `json:"wallet"`
	NonceAccounts  []string `json:"nonceAccounts"`
	NonceSignature string   `json:"nonceSignature"`
	SolGrant       float64  `json:"solGrant"`
}

// setup: offline readiness for a giver. Durable nonces (authority = wallet) and a setup transaction the wallet
// signs through MWA (test-USDC faucet + a devnet SOL grant for gifts and fees).
func (s *server) setup(r *http.Request) (any, error) {
	var in struct {
		Wallet string `json:"wallet"`
		Nonces int    `json:"nonces"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(nil, r.Body, maxBody)).Decode(&in); err != nil {
		return nil, httpError{400, "bad JSON body"}
	}
	owner, err := solana.PublicKeyFromBase58(in.Wallet)
	if err != nil {
		return nil, httpError{400, "invalid wallet address"}
	}
	s.mu.Lock()
	if time.Since(s.lastSeen[owner.String()]) < setupCooldown {
		s.mu.Unlock()
		return nil, httpError{429, "Setup was just done for this wallet; try again in a minute"}
	}
	s.lastSeen[owner.String()] = time.Now()
	s.mu.Unlock()
	count := in.Nonces
	if count <= 0 {
		count = defaultNonces
	}
	count = min(max(count, 1), 5)

	ctx := r.Context()
	var signed *passport.Signed
	var perr error
	done := make(chan struct{})
	go func() { signed, perr = s.issuer.Get(ctx); close(done) }()
	nonceSig, accounts, err := s.venue.CreateNonceAccounts(ctx, owner, count)
	<-done
	if err != nil {
		return nil, fmt.Errorf("nonce accounts: %w", err)
	}
	if perr != nil {
		return nil, fmt.Errorf("passport: %w", perr)
	}
	setupTx, err := s.venue.BuildSetupTx(ctx, owner, solGrant)
	if err != nil {
		return nil, fmt.Errorf("setup tx: %w", err)
	}
	rec := setupRecord{At: time.Now().UTC().Format(time.RFC3339Nano), Wallet: owner.String(), NonceAccounts: accounts, NonceSignature: nonceSig, SolGrant: solGrant / 1e9}
	if f, err := os.OpenFile(filepath.Join(s.dataDir, "setups.jsonl"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644); err == nil {
		_ = json.NewEncoder(f).Encode(rec)
		f.Close()
	}
	return map[string]any{
		"at": rec.At, "wallet": rec.Wallet, "nonceAccounts": rec.NonceAccounts, "nonceSignature": rec.NonceSignature, "solGrant": rec.SolGrant,
		"setupTx": setupTx.Base64, "lastValidBlockHeight": setupTx.LastValidBlockHeight, "passport": signed,
	}, nil
}

func cors(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("access-control-allow-origin", "*")
		w.Header().Set("access-control-allow-headers", "content-type")
		w.Header().Set("access-control-allow-methods", "GET, POST, OPTIONS")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

type statusWriter struct {
	http.ResponseWriter
	status int
}

func (w *statusWriter) WriteHeader(c int) { w.status = c; w.ResponseWriter.WriteHeader(c) }

func logged(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t := time.Now()
		sw := &statusWriter{ResponseWriter: w, status: 200}
		next.ServeHTTP(sw, r)
		log.Printf("%s %s %d %dms", r.Method, r.URL.Path, sw.status, time.Since(t).Milliseconds())
	})
}

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

// loadEnv reads KEY=VALUE lines from ENV_FILE (or ../.env) without overriding the environment. Never logs values.
func loadEnv() {
	path := os.Getenv("ENV_FILE")
	if path == "" {
		path = "../.env"
	}
	f, err := os.Open(path)
	if err != nil {
		return
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		k, v, ok := strings.Cut(line, "=")
		if !ok || strings.HasPrefix(line, "#") {
			continue
		}
		k = strings.TrimSpace(k)
		v = strings.Trim(strings.TrimSpace(v), `"'`)
		if _, set := os.LookupEnv(k); !set {
			os.Setenv(k, v)
		}
	}
}
