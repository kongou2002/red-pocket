// Package coins serves the Coins tab: trending Solana meme coins from CoinGecko (server-side key), cached.
package coins

import (
	"context"
	"encoding/json"
	"sort"
	"time"

	"redpocket/backend/internal/coingecko"
)

// Coin is one row of the Coins tab.
type Coin struct {
	ID        string    `json:"id"`
	Symbol    string    `json:"symbol"`
	Name      string    `json:"name"`
	Image     string    `json:"image"`
	PriceUSD  float64   `json:"priceUsd"`
	Change24h float64   `json:"change24h"`
	Volume24h float64   `json:"volume24h"`
	MarketCap float64   `json:"marketCap"`
	Spark     []float64 `json:"spark,omitempty"`
}

// List is the response: trending (by 24h volume) and top gainers (by 24h change) among Solana meme coins.
type List struct {
	FetchedAt  int64  `json:"fetchedAt"`
	Source     string `json:"source"`
	Trending   []Coin `json:"trending"`
	TopGainers []Coin `json:"topGainers"`
}

// Path is the CoinGecko call (Solana meme-coin category, ordered by volume, with a 7d sparkline).
const Path = "/coins/markets?vs_currency=usd&category=solana-meme-coins&order=volume_desc&per_page=30&page=1&sparkline=true&price_change_percentage=24h"

type market struct {
	ID        string   `json:"id"`
	Symbol    string   `json:"symbol"`
	Name      string   `json:"name"`
	Image     string   `json:"image"`
	Price     *float64 `json:"current_price"`
	Change    *float64 `json:"price_change_percentage_24h"`
	Volume    *float64 `json:"total_volume"`
	MarketCap *float64 `json:"market_cap"`
	Spark     *struct {
		Price []float64 `json:"price"`
	} `json:"sparkline_in_7d"`
}

func f(p *float64) float64 {
	if p == nil {
		return 0
	}
	return *p
}

// Fetch builds the list from one cached CoinGecko call.
func Fetch(ctx context.Context, cg coingecko.Fetcher, now time.Time) (*List, error) {
	raw, err := cg.Get(ctx, Path, 90*time.Second)
	if err != nil {
		return nil, err
	}
	var ms []market
	if err := json.Unmarshal(raw, &ms); err != nil {
		return nil, err
	}
	out := &List{FetchedAt: now.Unix(), Source: "CoinGecko /coins/markets (category solana-meme-coins)"}
	for _, m := range ms {
		if m.Price == nil || *m.Price <= 0 {
			continue
		}
		c := Coin{ID: m.ID, Symbol: upper(m.Symbol), Name: m.Name, Image: m.Image, PriceUSD: *m.Price, Change24h: f(m.Change), Volume24h: f(m.Volume), MarketCap: f(m.MarketCap)}
		if m.Spark != nil {
			c.Spark = thin(m.Spark.Price, 24)
		}
		out.Trending = append(out.Trending, c)
	}
	if len(out.Trending) > 20 {
		out.Trending = out.Trending[:20]
	}
	out.TopGainers = append([]Coin(nil), out.Trending...)
	sort.SliceStable(out.TopGainers, func(i, j int) bool { return out.TopGainers[i].Change24h > out.TopGainers[j].Change24h })
	return out, nil
}

func upper(s string) string {
	b := []byte(s)
	for i, c := range b {
		if c >= 'a' && c <= 'z' {
			b[i] = c - 32
		}
	}
	return string(b)
}

// thin keeps n evenly spaced points of a sparkline (the phone draws a tiny line, not a chart).
func thin(p []float64, n int) []float64 {
	if len(p) <= n {
		return p
	}
	out := make([]float64, n)
	for i := 0; i < n; i++ {
		out[i] = p[i*(len(p)-1)/(n-1)]
	}
	return out
}
