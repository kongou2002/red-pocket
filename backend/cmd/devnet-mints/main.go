// devnet-mints creates the DEVNET-ONLY test mints that stand in for meme coins (test BONK, test WIF), with the
// venue key as mint authority, and prints their addresses. They are priced from the real mainnet coins on
// CoinGecko and labelled "Devnet" in the app. Refuses to run against anything but devnet.
//
//	VENUE_KEYPAIR=../.keys/venue.json go run ./cmd/devnet-mints
package main

import (
	"context"
	"fmt"
	"log"
	"os"
	"strings"
	"time"

	"github.com/gagliardetto/solana-go"
	"github.com/gagliardetto/solana-go/programs/system"
	"github.com/gagliardetto/solana-go/programs/token"
	"github.com/gagliardetto/solana-go/rpc"

	"redpocket/backend/internal/venue"
)

func main() {
	url := os.Getenv("DEVNET_RPC_URL")
	if url == "" {
		url = rpc.DevNet_RPC
	}
	if !strings.Contains(url, "devnet") {
		log.Fatal("devnet-mints only runs against devnet")
	}
	key, err := venue.LoadKeypair(env("VENUE_KEYPAIR", "../.keys/venue.json"))
	if err != nil {
		log.Fatal(err)
	}
	c := rpc.New(url)
	ctx := context.Background()
	rent, err := c.GetMinimumBalanceForRentExemption(ctx, token.MINT_SIZE, rpc.CommitmentConfirmed)
	if err != nil {
		log.Fatal(err)
	}
	for _, m := range []struct {
		sym string
		dec uint8
	}{{"BONK", 5}, {"WIF", 6}} {
		mint := solana.NewWallet()
		bh, err := c.GetLatestBlockhash(ctx, rpc.CommitmentConfirmed)
		if err != nil {
			log.Fatal(err)
		}
		tx, err := solana.NewTransaction([]solana.Instruction{
			system.NewCreateAccountInstruction(rent, token.MINT_SIZE, solana.TokenProgramID, key.PublicKey(), mint.PublicKey()).Build(),
			token.NewInitializeMint2Instruction(m.dec, key.PublicKey(), key.PublicKey(), mint.PublicKey()).Build(),
		}, bh.Value.Blockhash, solana.TransactionPayer(key.PublicKey()))
		if err != nil {
			log.Fatal(err)
		}
		if _, err := tx.Sign(func(k solana.PublicKey) *solana.PrivateKey {
			if k.Equals(key.PublicKey()) {
				return &key
			}
			if k.Equals(mint.PublicKey()) {
				return &mint.PrivateKey
			}
			return nil
		}); err != nil {
			log.Fatal(err)
		}
		sig, err := c.SendTransaction(ctx, tx)
		if err != nil {
			log.Fatal(err)
		}
		time.Sleep(2 * time.Second)
		fmt.Printf("%s test mint %s (decimals %d) tx %s\n", m.sym, mint.PublicKey(), m.dec, sig)
	}
}

func env(k, d string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return d
}
