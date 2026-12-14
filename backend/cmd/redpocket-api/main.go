// redpocket-api: CoinGecko proxy (key stays here) that signs USD price passports, a JSON-RPC proxy for the app
// (reads + already-signed Red Pocket transactions, validated and rate-limited) for mainnet and devnet, and a
// devnet-only test faucet. On mainnet the API holds no funds and signs nothing on chain.
//
//	COINGECKO_PRO_API_KEY  required, never logged
//	PASSPORT_KEYPAIR       ed25519 signing key (Solana keypair JSON); its public key is pinned in the app
//	MAINNET_RPC_URL        mainnet-beta RPC (may contain a provider key; it stays on the server). Empty = mainnet off
//	DEVNET_RPC_URL         default https://api.devnet.solana.com (SOLANA_RPC_URL is accepted as a fallback)
//	VENUE_KEYPAIR          DEVNET ONLY: funds the test-SOL grant / test-USDC faucet. Optional; never used on mainnet
//	FAUCET_GRANT_SOL       devnet test SOL per grant, default 0.1 (plus test USDC from the shared faucet program)
//	FAUCET_WALLET_HOURS    one grant per wallet per this many hours, default 24
//	FAUCET_IP_PER_DAY      grants per client IP per UTC day, default 5
//	FAUCET_DAILY_SOL       total devnet SOL granted per UTC day, default 3
//	RPC_READS_PER_MIN      per client IP, default 300
//	RELAY_SENDS_PER_MIN    per client IP, default 20
//	LOG_FORMAT             json (default) or text
//	PORT / LISTEN_ADDR     default :8790 (LISTEN_ADDR e.g. 127.0.0.1:8790 behind Caddy)
//	PATH_PREFIX            optional, e.g. /redpocket when served at https://host/redpocket
//	DATA_DIR               state directory: faucet-state.json, devnet-funding.jsonl, pockets.json (default ./data)
//	POCKET_CLAIMS_PER_DEVICE  invite-link claims per device per hour, default 5
//	POCKET_CLAIMS_PER_IP      invite-link claims per client IP per hour, default 30
//	POCKET_REGISTERS_PER_IP   new pockets per client IP per hour, default 20
//	ENV_FILE               optional .env file to load first (default ../.env when present)
package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/ed25519"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gagliardetto/solana-go"
	"github.com/gagliardetto/solana-go/rpc"

	"redpocket/backend/internal/coingecko"
	"redpocket/backend/internal/coins"
	"redpocket/backend/internal/faucet"
	"redpocket/backend/internal/passport"
	"redpocket/backend/internal/pocket"
	"redpocket/backend/internal/receipt"
	"redpocket/backend/internal/relay"
	"redpocket/backend/internal/venue"
)

const (
	maxBody       = 64 << 10
	devnetRPCURL  = "https://api.devnet.solana.com"
	clusterMain   = "mainnet-beta"
	clusterDevnet = "devnet"
)

type httpError struct {
	status int
	msg    string
}

func (e httpError) Error() string { return e.msg }

type server struct {
	issuer   *passport.Issuer
	cg       *coingecko.Client
	rpcURLs  map[string]string // cluster -> upstream JSON-RPC URL (never sent to clients)
	venue    *venue.Venue      // devnet only, may be nil
	dataDir  string
	reads    *relay.Limiter
	sends    *relay.Limiter
	upstream *http.Client
	ledger   *faucet.Ledger // devnet faucet limits, nil when the faucet is off
	started  time.Time
	mu       sync.Mutex
}

func main() {
	loadEnv()
	var lh slog.Handler = slog.NewJSONHandler(os.Stdout, nil)
	if os.Getenv("LOG_FORMAT") == "text" {
		lh = slog.NewTextHandler(os.Stdout, nil)
	}
	slog.SetDefault(slog.New(lh))
	log.SetFlags(0)
	key := os.Getenv("COINGECKO_PRO_API_KEY")
	if key == "" {
		log.Fatal("COINGECKO_PRO_API_KEY is not set")
	}
	pk, err := venue.LoadKeypair(env("PASSPORT_KEYPAIR", "../.keys/passport.json"))
	if err != nil {
		log.Fatalf("passport key: %v", err)
	}
	cg := coingecko.New(key)
	s := &server{
		issuer:   &passport.Issuer{CG: cg, Key: ed25519.NewKeyFromSeed(pk[:32]), Now: time.Now},
		cg:       cg,
		rpcURLs:  map[string]string{clusterDevnet: env("DEVNET_RPC_URL", env("SOLANA_RPC_URL", devnetRPCURL))},
		dataDir:  env("DATA_DIR", "data"),
		reads:    relay.NewLimiter(envInt("RPC_READS_PER_MIN", 300), time.Minute),
		sends:    relay.NewLimiter(envInt("RELAY_SENDS_PER_MIN", 20), time.Minute),
		upstream: &http.Client{Timeout: 30 * time.Second},
		started:  time.Now(),
	}
	if u := os.Getenv("MAINNET_RPC_URL"); u != "" {
		s.rpcURLs[clusterMain] = u
	}
	if path := os.Getenv("VENUE_KEYPAIR"); path != "" {
		vk, err := venue.LoadKeypair(path)
		if err != nil {
			log.Fatalf("venue key (devnet faucet): %v", err)
		}
		s.venue = &venue.Venue{Key: vk, RPC: rpc.New(s.rpcURLs[clusterDevnet])}
	}
	if err := os.MkdirAll(s.dataDir, 0o755); err != nil {
		log.Fatal(err)
	}
	if s.venue != nil {
		lim := faucet.Limits{
			GrantLamports:  uint64(envFloat("FAUCET_GRANT_SOL", 0.1) * 1e9),
			WalletCooldown: time.Duration(envFloat("FAUCET_WALLET_HOURS", 24) * float64(time.Hour)),
			IPPerDay:       envInt("FAUCET_IP_PER_DAY", 5),
			DailyLamports:  uint64(envFloat("FAUCET_DAILY_SOL", 3) * 1e9),
		}
		if s.ledger, err = faucet.Open(s.dataDir, lim, nil); err != nil {
			log.Fatal(err)
		}
	}
	prefix := strings.TrimRight(os.Getenv("PATH_PREFIX"), "/")
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "uptimeSec": int(time.Since(s.started).Seconds())})
	})
	mux.HandleFunc("GET /api/health", s.json(s.health))
	mux.HandleFunc("GET /api/passport", s.json(func(r *http.Request) (any, error) { return s.issuer.Get(r.Context()) }))
	mux.HandleFunc("GET /api/receipt/{cluster}/{sig}", s.json(s.receipt))
	mux.HandleFunc("GET /api/coins", s.json(func(r *http.Request) (any, error) { return coins.Fetch(r.Context(), s.issuer.CG, time.Now()) }))
	mux.HandleFunc("GET /api/tokens", s.json(func(*http.Request) (any, error) { return map[string]any{"tokens": passport.GiftTokens}, nil }))
	mux.HandleFunc("POST /api/rpc/{cluster}", s.rpcProxy)
	mux.HandleFunc("POST /api/devnet/fund", s.json(s.devnetFund))
	pockets, err := pocket.Open(s.dataDir, envInt("POCKET_CLAIMS_PER_DEVICE", 5), envInt("POCKET_CLAIMS_PER_IP", 30), envInt("POCKET_REGISTERS_PER_IP", 20))
	if err != nil {
		log.Fatal(err)
	}
	pocket.Routes(mux, pockets)
	var h http.Handler = mux
	if prefix != "" {
		h = stripPrefix(prefix, mux)
	}
	addr := env("LISTEN_ADDR", ":"+env("PORT", "8790"))
	_, mainnet := s.rpcURLs[clusterMain]
	slog.Info("start", "addr", addr, "prefix", prefix, "passportSigner", s.issuer.Pubkey(), "mainnetRPC", mainnet, "devnetFaucet", s.venue != nil)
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

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("content-type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

func (s *server) json(fn func(*http.Request) (any, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 90*time.Second)
		defer cancel()
		body, err := fn(r.WithContext(ctx))
		if err != nil {
			status := http.StatusInternalServerError
			var he httpError
			if errors.As(err, &he) {
				status = he.status
			}
			writeJSON(w, status, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, body)
	}
}

func (s *server) health(r *http.Request) (any, error) {
	clusters := []string{}
	for c := range s.rpcURLs {
		clusters = append(clusters, c)
	}
	out := map[string]any{
		"ok":             true,
		"passportSigner": s.issuer.Pubkey(),
		"clusters":       clusters,
		"mainnetFunds":   "none: the API never signs or pays on mainnet",
		"coingeckoCalls": s.cg.Calls(),
	}
	if s.venue != nil {
		bal, err := s.venue.Balance(r.Context())
		f := s.ledger.Stats()
		f["venue"], f["venueSol"], f["err"] = s.venue.Pubkey().String(), bal, errString(err)
		out["devnetFaucet"] = f
	}
	return out, nil
}

func errString(err error) any {
	if err == nil {
		return nil
	}
	return err.Error()
}

type rpcRequest struct {
	JSONRPC string            `json:"jsonrpc"`
	ID      json.RawMessage   `json:"id"`
	Method  string            `json:"method"`
	Params  []json.RawMessage `json:"params"`
}

func rpcError(w http.ResponseWriter, status int, id json.RawMessage, code int, msg string) {
	if len(id) == 0 {
		id = json.RawMessage("null")
	}
	writeJSON(w, status, map[string]any{"jsonrpc": "2.0", "id": id, "error": map[string]any{"code": code, "message": msg}})
}

// rpcProxy forwards allow-listed reads and validated Red Pocket transactions to the cluster's upstream RPC, so the
// app ships no RPC key. Batches, writes other than sendTransaction, and non-Red Pocket transactions are refused.
func (s *server) rpcProxy(w http.ResponseWriter, r *http.Request) {
	cluster := r.PathValue("cluster")
	upstream, ok := s.rpcURLs[cluster]
	if !ok {
		rpcError(w, http.StatusServiceUnavailable, nil, -32001, fmt.Sprintf("cluster %q is not enabled on this API", cluster))
		return
	}
	ip := relay.ClientIP(r)
	if !s.reads.Allow(ip) {
		rpcError(w, http.StatusTooManyRequests, nil, -32005, "rate limited")
		return
	}
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxBody))
	if err != nil {
		rpcError(w, http.StatusRequestEntityTooLarge, nil, -32600, "request too large")
		return
	}
	var req rpcRequest
	if err := json.Unmarshal(raw, &req); err != nil {
		rpcError(w, http.StatusBadRequest, nil, -32600, "expected one JSON-RPC request (batches are not supported)")
		return
	}
	switch {
	case req.Method == "sendTransaction":
		if !s.sends.Allow(ip) {
			rpcError(w, http.StatusTooManyRequests, req.ID, -32005, "relay rate limited")
			return
		}
		var tx string
		if len(req.Params) == 0 || json.Unmarshal(req.Params[0], &tx) != nil {
			rpcError(w, http.StatusBadRequest, req.ID, -32602, "missing transaction")
			return
		}
		var opts struct {
			Encoding string `json:"encoding"`
		}
		if len(req.Params) > 1 {
			_ = json.Unmarshal(req.Params[1], &opts)
		}
		if opts.Encoding != "base64" {
			rpcError(w, http.StatusBadRequest, req.ID, -32602, "sendTransaction must use base64 encoding")
			return
		}
		var extra []solana.PublicKey
		if cluster == clusterDevnet {
			extra = append(extra, venue.FaucetProgram) // devnet test-USDC faucet; never allowed on mainnet
		}
		if _, err := relay.ValidateTx(tx, extra...); err != nil {
			rpcError(w, http.StatusBadRequest, req.ID, -32602, "relay refused: "+err.Error())
			return
		}
	case relay.ReadMethods[req.Method]:
	default:
		rpcError(w, http.StatusForbidden, req.ID, -32601, fmt.Sprintf("method %q is not proxied", req.Method))
		return
	}
	// Forward a re-encoded request, not the client's bytes, so duplicate keys or extra fields cannot smuggle a
	// different method past the checks above.
	if len(req.ID) == 0 {
		req.ID = json.RawMessage("1")
	}
	if req.Params == nil {
		req.Params = []json.RawMessage{}
	}
	clean, _ := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": req.ID, "method": req.Method, "params": req.Params})
	ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	defer cancel()
	up, _ := http.NewRequestWithContext(ctx, http.MethodPost, upstream, bytes.NewReader(clean))
	up.Header.Set("content-type", "application/json")
	res, err := s.upstream.Do(up)
	if err != nil {
		rpcError(w, http.StatusBadGateway, req.ID, -32002, "upstream RPC unreachable")
		return
	}
	defer res.Body.Close()
	w.Header().Set("content-type", "application/json")
	w.WriteHeader(res.StatusCode)
	_, _ = io.Copy(w, io.LimitReader(res.Body, 8<<20))
}

type fundRecord struct {
	At       string  `json:"at"`
	Wallet   string  `json:"wallet"`
	SolGrant float64 `json:"solGrant"`
}

// devnetFund returns a venue-signed devnet transaction (test-SOL grant + test-USDC faucet) for the wallet to co-sign.
// Devnet only; there is no equivalent on mainnet.
func (s *server) devnetFund(r *http.Request) (any, error) {
	if s.venue == nil {
		return nil, httpError{503, "devnet faucet is not configured on this API"}
	}
	var in struct {
		Wallet string `json:"wallet"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(nil, r.Body, maxBody)).Decode(&in); err != nil {
		return nil, httpError{400, "bad JSON body"}
	}
	owner, err := solana.PublicKeyFromBase58(in.Wallet)
	if err != nil {
		return nil, httpError{400, "invalid wallet address"}
	}
	ip := relay.ClientIP(r)
	if p, ok := s.ledger.PendingFor(owner.String()); ok {
		landed, expired, err := s.fundStatus(r.Context(), p)
		switch {
		case err != nil:
			return nil, httpError{502, "could not check your last faucet transaction on devnet, try again shortly"}
		case landed:
			s.ledger.Landed(owner.String()) // cooldown stays; Reserve below explains it
		case !expired:
			// Same transaction again: the wallet may sign it once more (e.g. after a "Blockhash not found").
			return map[string]any{"cluster": clusterDevnet, "wallet": owner.String(), "solGrant": float64(s.ledger.Limits.GrantLamports) / 1e9, "tx": p.Base64, "lastValidBlockHeight": p.LastValidBlockHeight}, nil
		default:
			slog.Info("faucet grant expired unlanded, released", "wallet", owner.String())
			s.ledger.Expired(owner.String())
		}
	}
	if err := s.ledger.Reserve(owner.String(), ip); err != nil {
		var d *faucet.Denied
		if errors.As(err, &d) {
			slog.Info("faucet denied", "reason", d.Reason, "retryAfterSec", int(d.RetryAfter.Seconds()))
			return nil, httpError{429, fmt.Sprintf("%s (retry in %s)", d.Reason, d.RetryAfter.Round(time.Minute))}
		}
		return nil, fmt.Errorf("faucet ledger: %w", err)
	}
	grant := s.ledger.Limits.GrantLamports
	tx, err := s.venue.BuildDevnetFundTx(r.Context(), owner, grant)
	if err != nil {
		s.ledger.Release(owner.String(), ip)
		return nil, fmt.Errorf("devnet fund tx: %w", err)
	}
	s.ledger.SetPending(owner.String(), faucet.Pending{Sig: tx.Tx.Signatures[0].String(), Base64: tx.Base64, LastValidBlockHeight: tx.LastValidBlockHeight, IP: ip, At: time.Now()})
	rec := fundRecord{At: time.Now().UTC().Format(time.RFC3339Nano), Wallet: owner.String(), SolGrant: float64(grant) / 1e9}
	slog.Info("faucet grant", "wallet", rec.Wallet, "sol", rec.SolGrant)
	if f, err := os.OpenFile(filepath.Join(s.dataDir, "devnet-funding.jsonl"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644); err == nil {
		_ = json.NewEncoder(f).Encode(rec)
		f.Close()
	}
	return map[string]any{"cluster": clusterDevnet, "wallet": rec.Wallet, "solGrant": rec.SolGrant, "tx": tx.Base64, "lastValidBlockHeight": tx.LastValidBlockHeight}, nil
}

// fundStatus says whether a pending grant transaction landed, or can no longer land because its blockhash expired.
// A transaction that landed with an error delivered nothing, so it counts as expired.
func (s *server) fundStatus(ctx context.Context, p faucet.Pending) (landed, expired bool, err error) {
	sig, err := solana.SignatureFromBase58(p.Sig)
	if err != nil {
		return false, true, nil
	}
	st, err := s.venue.RPC.GetSignatureStatuses(ctx, true, sig)
	if err != nil {
		return false, false, err
	}
	if len(st.Value) == 1 && st.Value[0] != nil {
		if st.Value[0].Err == nil {
			return true, false, nil
		}
		return false, true, nil
	}
	h, err := s.venue.RPC.GetBlockHeight(ctx, rpc.CommitmentConfirmed)
	if err != nil {
		return false, false, err
	}
	return false, h > p.LastValidBlockHeight, nil
}

func cors(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("access-control-allow-origin", "*")
		w.Header().Set("access-control-allow-headers", "content-type, solana-client")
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
		slog.Info("http", "method", r.Method, "path", r.URL.Path, "status", sw.status, "ms", time.Since(t).Milliseconds(), "ip", relay.ClientIP(r))
	})
}

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

func envFloat(k string, def float64) float64 {
	if f, err := strconv.ParseFloat(os.Getenv(k), 64); err == nil && f > 0 {
		return f
	}
	return def
}

func envInt(k string, def int) int {
	if n, err := strconv.Atoi(os.Getenv(k)); err == nil && n > 0 {
		return n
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

// receipt returns a settlement attestation signed with the passport key, after the API looked the signature up on
// the chain itself. Relays attach it to receipts; phones only show "settled" for receipts that carry one.
func (s *server) receipt(r *http.Request) (any, error) {
	cluster := r.PathValue("cluster")
	upstream, ok := s.rpcURLs[cluster]
	if !ok {
		return nil, httpError{http.StatusNotFound, fmt.Sprintf("cluster %q is not enabled on this API", cluster)}
	}
	sig, err := solana.SignatureFromBase58(r.PathValue("sig"))
	if err != nil {
		return nil, httpError{http.StatusBadRequest, "bad signature"}
	}
	st, err := receipt.Lookup(r.Context(), rpc.New(upstream), sig)
	if err != nil {
		return nil, httpError{http.StatusBadGateway, "rpc: " + err.Error()}
	}
	att, err := receipt.Attest(s.issuer.Key, cluster, sig.String(), st, time.Now())
	if errors.Is(err, receipt.ErrNotFound) {
		return nil, httpError{http.StatusNotFound, err.Error()}
	}
	return att, err
}
