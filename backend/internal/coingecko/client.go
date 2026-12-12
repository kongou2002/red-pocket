// Package coingecko is the server-side CoinGecko Pro client. The API key never leaves this process.
package coingecko

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

// BaseURL is the CoinGecko Pro API root.
const BaseURL = "https://pro-api.coingecko.com/api/v3"

// Fetcher returns the raw JSON body for a path+query (relative to BaseURL).
type Fetcher interface {
	Get(ctx context.Context, pathAndQuery string, ttl time.Duration) ([]byte, error)
}

// Call is one logged request (path only, never the key).
type Call struct {
	At     string `json:"at"`
	Path   string `json:"path"`
	Status int    `json:"status"`
}

// Client calls CoinGecko with a small TTL cache.
type Client struct {
	Key  string
	HTTP *http.Client

	mu    sync.Mutex
	cache map[string]entry
	log   []Call
}

type entry struct {
	at   time.Time
	ttl  time.Duration
	body []byte
}

// New returns a client for the given Pro API key.
func New(key string) *Client {
	return &Client{Key: key, HTTP: &http.Client{Timeout: 20 * time.Second}, cache: map[string]entry{}}
}

// Get implements Fetcher.
func (c *Client) Get(ctx context.Context, pq string, ttl time.Duration) ([]byte, error) {
	c.mu.Lock()
	if e, ok := c.cache[pq]; ok && time.Since(e.at) < e.ttl {
		c.mu.Unlock()
		return e.body, nil
	}
	c.mu.Unlock()
	if c.Key == "" {
		return nil, fmt.Errorf("COINGECKO_PRO_API_KEY is not set")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, BaseURL+pq, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("x-cg-pro-api-key", c.Key)
	req.Header.Set("accept", "application/json")
	res, err := c.HTTP.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	body, err := io.ReadAll(res.Body)
	if err != nil {
		return nil, err
	}
	c.mu.Lock()
	c.log = append([]Call{{At: time.Now().UTC().Format(time.RFC3339), Path: strings.SplitN(pq, "?", 2)[0], Status: res.StatusCode}}, c.log...)
	if len(c.log) > 30 {
		c.log = c.log[:30]
	}
	c.mu.Unlock()
	if res.StatusCode != http.StatusOK {
		snippet := string(body)
		if len(snippet) > 160 {
			snippet = snippet[:160]
		}
		return nil, fmt.Errorf("coingecko %d on %s: %s", res.StatusCode, strings.SplitN(pq, "?", 2)[0], snippet)
	}
	c.mu.Lock()
	c.cache[pq] = entry{at: time.Now(), ttl: ttl, body: body}
	c.mu.Unlock()
	return body, nil
}

// Calls returns the most recent calls (paths only).
func (c *Client) Calls() []Call {
	c.mu.Lock()
	defer c.mu.Unlock()
	return append([]Call(nil), c.log...)
}

// Replay serves recorded responses from a directory (used by parity tests).
type Replay struct{ Dir string }

var nonWord = regexp.MustCompile(`[^A-Za-z0-9]+`)

// FixtureName maps a path+query to the recorded file name (same rule as the JS capture script).
func FixtureName(pq string) string {
	k := nonWord.ReplaceAllString(pq, "_")
	if len(k) > 180 {
		k = k[:180]
	}
	return k + ".json"
}

// Get implements Fetcher.
func (r Replay) Get(_ context.Context, pq string, _ time.Duration) ([]byte, error) {
	return os.ReadFile(filepath.Join(r.Dir, FixtureName(pq)))
}
