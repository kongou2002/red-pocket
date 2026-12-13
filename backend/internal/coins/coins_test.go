package coins

import (
	"context"
	"testing"
	"time"
)

type fake struct{ body string }

func (f fake) Get(context.Context, string, time.Duration) ([]byte, error) { return []byte(f.body), nil }

func TestFetchSortsAndCleans(t *testing.T) {
	body := `[
	 {"id":"bonk","symbol":"bonk","name":"Bonk","image":"x","current_price":0.0000242,"price_change_percentage_24h":12.4,"total_volume":5e8,"market_cap":1.8e9,"sparkline_in_7d":{"price":[1,2,3]}},
	 {"id":"dogwifcoin","symbol":"wif","name":"dogwifhat","image":"y","current_price":1.85,"price_change_percentage_24h":-3.1,"total_volume":3e8},
	 {"id":"dead","symbol":"dead","name":"Dead","current_price":null},
	 {"id":"popcat","symbol":"popcat","name":"Popcat","current_price":0.41,"price_change_percentage_24h":21.7,"total_volume":1e8}
	]`
	l, err := Fetch(context.Background(), fake{body}, time.Unix(100, 0))
	if err != nil {
		t.Fatal(err)
	}
	if len(l.Trending) != 3 || l.Trending[0].Symbol != "BONK" || l.Trending[1].Symbol != "WIF" {
		t.Fatalf("trending %+v", l.Trending)
	}
	if l.TopGainers[0].Symbol != "POPCAT" || l.TopGainers[2].Symbol != "WIF" {
		t.Fatalf("gainers %+v", l.TopGainers)
	}
	if l.FetchedAt != 100 || len(l.Trending[0].Spark) != 3 {
		t.Fatal("fetchedAt or spark")
	}
}
