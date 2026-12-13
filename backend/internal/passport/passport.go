// Package passport builds and signs the "price passport": a USD CoinGecko snapshot that phones carry and
// verify offline against a pinned ed25519 public key. The body bytes are what gets signed.
package passport

import (
	"context"
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gagliardetto/solana-go"

	"redpocket/backend/internal/coingecko"
	"redpocket/backend/internal/ojson"
)

// Token is a giftable asset (mirrors shared/tokens.ts GIFT_TOKENS).
type Token struct {
	Symbol      string `json:"symbol"`
	Name        string `json:"name"`
	CoingeckoID string `json:"coingeckoId"`
	MainnetMint string `json:"mainnetMint"`
	DevnetMint  string `json:"devnetMint"`
	Decimals    int    `json:"decimals"`
}

// TestUSDCMint is the devnet test-USDC mint of the shared Long Tail faucet program.
const TestUSDCMint = "EFro9X1hsDcxiGkefaUKZraSDdSXwQP77Yn42aTSrTgS"

// GiftTokens are devnet SOL and devnet test USDC, priced from their real mainnet counterparts.
var GiftTokens = []Token{
	{Symbol: "SOL", Name: "SOL (devnet)", CoingeckoID: "solana", MainnetMint: "So11111111111111111111111111111111111111112", DevnetMint: "native", Decimals: 9},
	{Symbol: "USDC", Name: "Test USDC (devnet)", CoingeckoID: "usd-coin", MainnetMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", DevnetMint: TestUSDCMint, Decimals: 6},
	{Symbol: "BONK", Name: "Test BONK (devnet)", CoingeckoID: "bonk", MainnetMint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", DevnetMint: TestBONKMint, Decimals: 5},
	{Symbol: "WIF", Name: "Test WIF (devnet)", CoingeckoID: "dogwifcoin", MainnetMint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", DevnetMint: TestWIFMint, Decimals: 6},
}

// Devnet stand-ins for meme coins, minted by the venue key (cmd/devnet-mints), priced from the mainnet coins.
const (
	TestBONKMint = "5zGNxBZs2QovfNsbovKRoR9R7BHjwxYLftsDm74SEr6H"
	TestWIFMint  = "4yKhyBszmTZGGUmpvLX4W7dFeKvYQWvzgRszcM3RoZFe"
)

// ExitAssets: a gift only counts as sellable into one of these mainnet mints. Without this filter, spoofed
// pools (e.g. "MONERO / SOL" reporting a $1.8B reserve) win a plain reserve sort.
var ExitAssets = map[string]string{
	"So11111111111111111111111111111111111111112":  "SOL",
	"EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v": "USDC",
	"Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB": "USDT",
}

// Signed is a signed snapshot. Only Body is signed; Minis are compact per-token snapshots for packets.
type Signed struct {
	Body   string            `json:"body"`
	Sig    string            `json:"sig"`
	Signer string            `json:"signer"`
	Minis  map[string]Signed `json:"minis,omitempty"`
}

// Issuer builds passports with a CoinGecko fetcher and an ed25519 key, caching one per minute.
type Issuer struct {
	CG  coingecko.Fetcher
	Key ed25519.PrivateKey
	// Tokens to price; nil means GiftTokens. (The golden parity test pins the original SOL + USDC pair.)
	Tokens []Token
	Now    func() time.Time
	mu     sync.Mutex
	last   *Signed
	at     int64
}

// Pubkey is the base58 signer address pinned in the app.
func (is *Issuer) Pubkey() string {
	return solana.PublicKeyFromBytes(is.Key.Public().(ed25519.PublicKey)).String()
}

// Get returns a signed passport, rebuilt at most once a minute.
func (is *Issuer) Get(ctx context.Context) (*Signed, error) {
	now := is.Now().Unix()
	is.mu.Lock()
	if is.last != nil && now-is.at < 60 {
		s := is.last
		is.mu.Unlock()
		return s, nil
	}
	is.mu.Unlock()
	s, err := is.Build(ctx, now)
	if err != nil {
		return nil, err
	}
	is.mu.Lock()
	is.last, is.at = s, now
	is.mu.Unlock()
	return s, nil
}

// Build fetches CoinGecko data and signs a passport stamped with fetchedAt.
func (is *Issuer) Build(ctx context.Context, fetchedAt int64) (*Signed, error) {
	toks := is.Tokens
	if toks == nil {
		toks = GiftTokens
	}
	ids := make([]string, 0, len(toks))
	mints := make([]string, 0, len(toks))
	for _, t := range toks {
		ids = append(ids, t.CoingeckoID)
		mints = append(mints, t.MainnetMint)
	}
	simplePath := "/simple/price?ids=" + strings.Join(ids, ",") + "&vs_currencies=usd"
	var simple map[string]map[string]any
	if err := getJSON(ctx, is.CG, simplePath+"&include_last_updated_at=true", 60*time.Second, &simple); err != nil {
		return nil, err
	}
	var onchain struct {
		Data struct {
			Attributes struct {
				TokenPrices map[string]any `json:"token_prices"`
			} `json:"attributes"`
		} `json:"data"`
	}
	if err := getJSON(ctx, is.CG, "/onchain/simple/networks/solana/token_price/"+strings.Join(mints, ","), 60*time.Second, &onchain); err != nil {
		return nil, err
	}
	tokens := make([]ojson.Obj, 0, len(toks))
	for _, t := range toks {
		e, err := tokenEntry(ctx, is.CG, t, simple[t.CoingeckoID], onchain.Data.Attributes.TokenPrices)
		if err != nil {
			return nil, err
		}
		tokens = append(tokens, e)
	}
	fx := ojson.Obj{{K: "usd", V: 1}}
	body := ojson.Obj{
		{K: "v", V: 1},
		{K: "issuer", V: "red-pocket-proxy"},
		{K: "source", V: "Data by CoinGecko API"},
		{K: "network", V: "solana"},
		{K: "fetchedAt", V: fetchedAt},
		{K: "fx", V: fx},
		{K: "tokens", V: tokens},
		{K: "endpoints", V: []string{
			simplePath,
			"/onchain/simple/networks/solana/token_price/{mints}",
			"/onchain/networks/solana/tokens/{mint}/pools",
			"/onchain/networks/solana/pools/{pool}?include_composition=true",
		}},
	}
	signed, err := is.sign(body)
	if err != nil {
		return nil, err
	}
	signed.Minis = map[string]Signed{}
	for i, t := range toks {
		mini := ojson.Obj{
			{K: "v", V: 1},
			{K: "kind", V: "mini"},
			{K: "issuer", V: "red-pocket-proxy"},
			{K: "source", V: "Data by CoinGecko API"},
			{K: "fetchedAt", V: fetchedAt},
			{K: "fx", V: fx},
			{K: "tokens", V: []ojson.Obj{tokens[i]}},
		}
		m, err := is.sign(mini)
		if err != nil {
			return nil, err
		}
		signed.Minis[t.Symbol] = *m
	}
	return signed, nil
}

func (is *Issuer) sign(body ojson.Obj) (*Signed, error) {
	b, err := ojson.Marshal(body)
	if err != nil {
		return nil, err
	}
	sig := ed25519.Sign(is.Key, b)
	return &Signed{Body: string(b), Sig: base64.StdEncoding.EncodeToString(sig), Signer: is.Pubkey()}, nil
}

func getJSON(ctx context.Context, f coingecko.Fetcher, pq string, ttl time.Duration, out any) error {
	b, err := f.Get(ctx, pq, ttl)
	if err != nil {
		return err
	}
	if err := json.Unmarshal(b, out); err != nil {
		return fmt.Errorf("decode %s: %w", strings.SplitN(pq, "?", 2)[0], err)
	}
	return nil
}

// num mirrors JS `v == null ? null : Number(v)` for JSON strings and numbers.
func num(v any) any {
	switch x := v.(type) {
	case nil:
		return nil
	case float64:
		return x
	case string:
		f, err := strconv.ParseFloat(strings.TrimSpace(x), 64)
		if err != nil {
			return nil
		}
		return f
	default:
		return nil
	}
}

func numf(v any) float64 {
	if f, ok := num(v).(float64); ok {
		return f
	}
	return 0
}

type pool struct {
	ID         string `json:"id"`
	Attributes struct {
		Address               string         `json:"address"`
		Name                  string         `json:"name"`
		ReserveInUSD          any            `json:"reserve_in_usd"`
		VolumeUSD             map[string]any `json:"volume_usd"`
		PriceChangePercentage map[string]any `json:"price_change_percentage"`
		Transactions          map[string]struct {
			Buys  any `json:"buys"`
			Sells any `json:"sells"`
		} `json:"transactions"`
		Raw map[string]any `json:"-"`
	} `json:"attributes"`
	Relationships struct {
		BaseToken  struct{ Data struct{ ID string } } `json:"base_token"`
		QuoteToken struct{ Data struct{ ID string } } `json:"quote_token"`
		Dex        struct {
			Data *struct{ ID string } `json:"data"`
		} `json:"dex"`
	} `json:"relationships"`
}

// deepestPool: deepest pool whose other side is SOL/USDC/USDT and that traded in the last 24 h.
func deepestPool(ctx context.Context, f coingecko.Fetcher, mint string) (*pool, int, error) {
	var d struct {
		Data []pool `json:"data"`
	}
	if err := getJSON(ctx, f, "/onchain/networks/solana/tokens/"+mint+"/pools?page=1", 120*time.Second, &d); err != nil {
		return nil, 0, err
	}
	var eligible []pool
	for _, p := range d.Data {
		b := strings.TrimPrefix(p.Relationships.BaseToken.Data.ID, "solana_")
		q := strings.TrimPrefix(p.Relationships.QuoteToken.Data.ID, "solana_")
		other := ""
		if b == mint {
			other = q
		} else if q == mint {
			other = b
		}
		if other == "" || other == mint {
			continue
		}
		if _, ok := ExitAssets[other]; !ok {
			continue
		}
		if numf(p.Attributes.ReserveInUSD) > 0 && numf(p.Attributes.VolumeUSD["h24"]) > 0 {
			eligible = append(eligible, p)
		}
	}
	sort.SliceStable(eligible, func(i, j int) bool {
		return numf(eligible[i].Attributes.ReserveInUSD) > numf(eligible[j].Attributes.ReserveInUSD)
	})
	if len(eligible) == 0 {
		return nil, len(d.Data), nil
	}
	return &eligible[0], len(d.Data), nil
}

func tokenEntry(ctx context.Context, f coingecko.Fetcher, t Token, s map[string]any, onchain map[string]any) (ojson.Obj, error) {
	if s == nil {
		return nil, fmt.Errorf("no /simple/price entry for %s", t.CoingeckoID)
	}
	base := ojson.Obj{
		{K: "symbol", V: t.Symbol},
		{K: "name", V: t.Name},
		{K: "coingeckoId", V: t.CoingeckoID},
		{K: "mainnetMint", V: t.MainnetMint},
		{K: "devnetMint", V: t.DevnetMint},
		{K: "decimals", V: t.Decimals},
		{K: "priceUsd", V: s["usd"]},
		{K: "lastUpdatedAt", V: s["last_updated_at"]},
		{K: "onchainPriceUsd", V: num(onchain[t.MainnetMint])},
	}
	p, count, err := deepestPool(ctx, f, t.MainnetMint)
	if err != nil {
		return nil, err
	}
	if p == nil {
		return append(base, ojson.KV{K: "poolAddress", V: nil}, ojson.KV{K: "exitSideLiquidityUsd", V: 0}, ojson.KV{K: "giftSideBalance", V: 0}, ojson.KV{K: "poolsSeen", V: count}), nil
	}
	var d struct {
		Data struct {
			Attributes    map[string]any `json:"attributes"`
			Relationships struct {
				BaseToken struct{ Data struct{ ID string } } `json:"base_token"`
				Dex       struct {
					Data *struct{ ID string } `json:"data"`
				} `json:"dex"`
			} `json:"relationships"`
		} `json:"data"`
	}
	if err := getJSON(ctx, f, "/onchain/networks/solana/pools/"+p.Attributes.Address+"?include_composition=true", 60*time.Second, &d); err != nil {
		return nil, err
	}
	a := d.Data.Attributes
	isBase := d.Data.Relationships.BaseToken.Data.ID == "solana_"+t.MainnetMint
	gift, exit := "quote", "base"
	if isBase {
		gift, exit = "base", "quote"
	}
	var dex any
	if d.Data.Relationships.Dex.Data != nil {
		dex = d.Data.Relationships.Dex.Data.ID
	}
	name, _ := a["name"].(string)
	parts := strings.Split(name, " / ")
	idx := 0
	if isBase {
		idx = 1
	}
	var exitSymbol any = exit
	if idx < len(parts) {
		exitSymbol = parts[idx]
	}
	sub := func(m any, k string) any {
		if mm, ok := m.(map[string]any); ok {
			return mm[k]
		}
		return nil
	}
	h24tx := sub(a["transactions"], "h24")
	orNull := func(v any) any {
		if v == nil {
			return nil
		}
		return v
	}
	return append(base,
		ojson.KV{K: "poolsSeen", V: count},
		ojson.KV{K: "poolAddress", V: a["address"]},
		ojson.KV{K: "poolName", V: a["name"]},
		ojson.KV{K: "dex", V: dex},
		ojson.KV{K: "reserveUsd", V: num(a["reserve_in_usd"])},
		ojson.KV{K: "giftSideBalance", V: num(a[gift+"_token_balance"])},
		ojson.KV{K: "giftSideLiquidityUsd", V: num(a[gift+"_token_liquidity_usd"])},
		ojson.KV{K: "exitSideBalance", V: num(a[exit+"_token_balance"])},
		ojson.KV{K: "exitSideLiquidityUsd", V: num(a[exit+"_token_liquidity_usd"])},
		ojson.KV{K: "exitSymbol", V: exitSymbol},
		ojson.KV{K: "volume24hUsd", V: num(sub(a["volume_usd"], "h24"))},
		ojson.KV{K: "sells24h", V: orNull(sub(h24tx, "sells"))},
		ojson.KV{K: "buys24h", V: orNull(sub(h24tx, "buys"))},
		ojson.KV{K: "priceChange24h", V: num(sub(a["price_change_percentage"], "h24"))},
	), nil
}
