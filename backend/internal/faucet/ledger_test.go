package faucet

import (
	"errors"
	"testing"
	"time"
)

func TestLedgerLimitsAndPersistence(t *testing.T) {
	dir := t.TempDir()
	clock := time.Date(2026, 12, 14, 10, 0, 0, 0, time.UTC)
	now := func() time.Time { return clock }
	lim := Limits{GrantLamports: 100, WalletCooldown: 24 * time.Hour, IPPerDay: 2, DailyLamports: 250}
	g, err := Open(dir, lim, now)
	if err != nil {
		t.Fatal(err)
	}
	var d *Denied
	if err := g.Reserve("w1", "ip1"); err != nil {
		t.Fatal(err)
	}
	if err := g.Reserve("w1", "ip2"); !errors.As(err, &d) {
		t.Fatal("same wallet twice must be denied")
	}
	if err := g.Reserve("w2", "ip1"); err != nil {
		t.Fatal(err)
	}
	if err := g.Reserve("w3", "ip1"); !errors.As(err, &d) {
		t.Fatal("third grant from one IP must be denied")
	}
	if err := g.Reserve("w3", "ip2"); !errors.As(err, &d) || d.Reason == "" {
		t.Fatal("daily budget (250) must stop the third grant of 100")
	}
	// survives a restart
	g2, _ := Open(dir, lim, now)
	if err := g2.Reserve("w1", "ip3"); err == nil {
		t.Fatal("wallet cooldown lost across restart")
	}
	// next UTC day: IP and budget reset, wallet cooldown still applies until 24 h passed
	clock = clock.Add(15 * time.Hour)
	if err := g2.Reserve("w4", "ip1"); err != nil {
		t.Fatalf("new day should reset IP and budget: %v", err)
	}
	if err := g2.Reserve("w1", "ip9"); err == nil {
		t.Fatal("wallet cooldown must span midnight")
	}
	clock = clock.Add(10 * time.Hour)
	if err := g2.Reserve("w1", "ip9"); err != nil {
		t.Fatalf("after 25 h the wallet may claim again: %v", err)
	}
	g2.Release("w1", "ip9")
	if err := g2.Reserve("w1", "ip9"); err != nil {
		t.Fatalf("release must undo the reservation: %v", err)
	}
}
