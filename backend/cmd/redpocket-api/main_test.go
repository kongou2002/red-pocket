package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gagliardetto/solana-go"
	"github.com/gagliardetto/solana-go/programs/system"

	"redpocket/backend/internal/relay"
)

type rt func(*http.Request) (*http.Response, error)

func (f rt) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

// testServer forwards to a fake upstream that records what reached it (no network, no ports).
func testServer(forwarded *[]string) http.Handler {
	s := &server{
		rpcURLs: map[string]string{clusterMain: "https://mainnet.example/rpc?api-key=secret", clusterDevnet: "https://devnet.example"},
		reads:   relay.NewLimiter(100, time.Minute),
		sends:   relay.NewLimiter(2, time.Minute),
		upstream: &http.Client{Transport: rt(func(r *http.Request) (*http.Response, error) {
			b, _ := io.ReadAll(r.Body)
			var req rpcRequest
			_ = json.Unmarshal(b, &req)
			*forwarded = append(*forwarded, r.URL.Host+" "+req.Method)
			return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"jsonrpc":"2.0","id":1,"result":"ok"}`)), Header: http.Header{}}, nil
		})},
	}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /api/rpc/{cluster}", s.rpcProxy)
	return mux
}

func call(h http.Handler, cluster, body string) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/api/rpc/"+cluster, strings.NewReader(body))
	req.RemoteAddr = "203.0.113.7:5555"
	h.ServeHTTP(rec, req)
	return rec
}

func giftTx(t *testing.T, memo string) string {
	w := solana.NewWallet().PrivateKey
	ixs := []solana.Instruction{
		system.NewTransferInstruction(1000, w.PublicKey(), solana.NewWallet().PublicKey()).Build(),
		solana.NewInstruction(solana.MemoProgramID, solana.AccountMetaSlice{}, []byte(memo)),
	}
	tx, err := solana.NewTransaction(ixs, solana.Hash{9}, solana.TransactionPayer(w.PublicKey()))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Sign(func(solana.PublicKey) *solana.PrivateKey { return &w }); err != nil {
		t.Fatal(err)
	}
	b, _ := tx.ToBase64()
	return b
}

func send(tx string) string {
	return `{"jsonrpc":"2.0","id":1,"method":"sendTransaction","params":["` + tx + `",{"encoding":"base64"}]}`
}

func TestRPCProxy(t *testing.T) {
	var fwd []string
	h := testServer(&fwd)

	if r := call(h, "mainnet-beta", `{"jsonrpc":"2.0","id":1,"method":"getBalance","params":["11111111111111111111111111111111"]}`); r.Code != 200 {
		t.Fatalf("read refused: %d %s", r.Code, r.Body)
	}
	if r := call(h, "mainnet-beta", `{"jsonrpc":"2.0","id":1,"method":"requestAirdrop","params":[]}`); r.Code != 403 {
		t.Fatalf("non-allowlisted method: %d", r.Code)
	}
	if r := call(h, "testnet", `{"jsonrpc":"2.0","id":1,"method":"getHealth"}`); r.Code != 503 {
		t.Fatalf("unknown cluster: %d", r.Code)
	}
	if r := call(h, "mainnet-beta", `[{"jsonrpc":"2.0","id":1,"method":"getHealth"}]`); r.Code != 400 {
		t.Fatalf("batch: %d", r.Code)
	}
	if r := call(h, "mainnet-beta", send(giftTx(t, "gm"))); r.Code != 400 || !strings.Contains(r.Body.String(), "relay refused") {
		t.Fatalf("non-Red Pocket tx relayed: %d %s", r.Code, r.Body)
	}
	if r := call(h, "mainnet-beta", send(giftTx(t, "redpocket:v1 usd=1.00 rate=1 snap=00"))); r.Code != 200 {
		t.Fatalf("genuine tx refused: %d %s", r.Code, r.Body)
	}
	// relay limit is 2/min/IP in this test; the refused one above counted too
	if r := call(h, "mainnet-beta", send(giftTx(t, "redpocket:v1 usd=1.00 rate=1 snap=00"))); r.Code != 429 {
		t.Fatalf("relay rate limit: %d", r.Code)
	}
	// Duplicate "method" keys: Go keeps the last one (getHealth) and only that is forwarded, re-encoded.
	call(h, "devnet", `{"jsonrpc":"2.0","id":1,"method":"requestAirdrop","method":"getHealth"}`)
	want := []string{"mainnet.example getBalance", "mainnet.example sendTransaction", "devnet.example getHealth"}
	if strings.Join(fwd, "|") != strings.Join(want, "|") {
		t.Fatalf("forwarded %v, want %v", fwd, want)
	}
	if r := call(h, "mainnet-beta", `{"jsonrpc":"2.0","id":1,"method":"getHealth"}`); strings.Contains(r.Body.String(), "secret") {
		t.Fatal("upstream URL leaked")
	}
}
