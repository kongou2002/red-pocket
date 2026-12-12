// mainnet-preflight: READ-ONLY check of what a giver pays to prepare a Red Pocket offline kit on a cluster.
// It builds the exact kit transaction the app builds (createAccountWithSeed + nonceInitialize per envelope + memo,
// wallet = payer = only signer), then asks the RPC for rent, the fee for that message and a simulation with
// sigVerify=false. Nothing is signed or sent; no key is loaded.
//
//	go run ./cmd/mainnet-preflight --wallet <pubkey> [--nonces 3] [--cluster mainnet-beta|devnet]
//	RPC: MAINNET_RPC_URL (mainnet-beta) / DEVNET_RPC_URL (default public devnet)
package main

import (
	"context"
	"encoding/base64"
	"flag"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/gagliardetto/solana-go"
	"github.com/gagliardetto/solana-go/programs/system"
	"github.com/gagliardetto/solana-go/rpc"
)

const nonceSpace = 80

func main() {
	wallet := flag.String("wallet", "", "giver wallet public key (base58)")
	count := flag.Int("nonces", 3, "envelopes in the kit (1-10)")
	cluster := flag.String("cluster", "mainnet-beta", "mainnet-beta or devnet")
	flag.Parse()
	owner, err := solana.PublicKeyFromBase58(*wallet)
	if err != nil || *count < 1 || *count > 10 {
		fail("usage: mainnet-preflight --wallet <pubkey> [--nonces 1-10] [--cluster mainnet-beta|devnet]")
	}
	url := os.Getenv("DEVNET_RPC_URL")
	if url == "" {
		url = rpc.DevNet_RPC
	}
	if *cluster == "mainnet-beta" {
		url = os.Getenv("MAINNET_RPC_URL")
		if url == "" {
			fail("MAINNET_RPC_URL is not set (the public endpoint refuses this client; use your provider URL)")
		}
	} else if *cluster != "devnet" {
		fail("cluster must be mainnet-beta or devnet")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	c := rpc.New(url)

	rent, err := c.GetMinimumBalanceForRentExemption(ctx, nonceSpace, rpc.CommitmentConfirmed)
	check("getMinimumBalanceForRentExemption", err)
	bh, err := c.GetLatestBlockhash(ctx, rpc.CommitmentConfirmed)
	check("getLatestBlockhash", err)
	bal, err := c.GetBalance(ctx, owner, rpc.CommitmentConfirmed)
	check("getBalance", err)

	var ixs []solana.Instruction
	var addrs []string
	tag := fmt.Sprintf("pf%d", time.Now().Unix()%100000)
	for i := 0; i < *count; i++ {
		seed := fmt.Sprintf("rp-%s-%d", tag, i)
		nonce, err := solana.CreateWithSeed(owner, seed, solana.SystemProgramID)
		check("createWithSeed", err)
		addrs = append(addrs, nonce.String())
		ixs = append(ixs,
			system.NewCreateAccountWithSeedInstruction(owner, seed, rent, nonceSpace, solana.SystemProgramID, owner, nonce, owner).Build(),
			system.NewInitializeNonceAccountInstruction(owner, nonce, solana.SysVarRecentBlockHashesPubkey, solana.SysVarRentPubkey).Build(),
		)
	}
	ixs = append(ixs, solana.NewInstruction(solana.MemoProgramID, solana.AccountMetaSlice{}, []byte("redpocket:nonces")))
	tx, err := solana.NewTransaction(ixs, bh.Value.Blockhash, solana.TransactionPayer(owner))
	check("build", err)
	tx.Signatures = make([]solana.Signature, tx.Message.Header.NumRequiredSignatures)
	msg, err := tx.Message.MarshalBinary()
	check("message", err)
	fee, err := c.GetFeeForMessage(ctx, base64.StdEncoding.EncodeToString(msg), rpc.CommitmentConfirmed)
	check("getFeeForMessage", err)
	feeLamports := uint64(0)
	if fee.Value != nil {
		feeLamports = *fee.Value
	}
	sim, simErr := c.SimulateTransactionWithOpts(ctx, tx, &rpc.SimulateTransactionOpts{SigVerify: false, Commitment: rpc.CommitmentConfirmed})

	total := rent*uint64(*count) + feeLamports
	sol := func(l uint64) string { return fmt.Sprintf("%.9f SOL", float64(l)/1e9) }
	fmt.Printf("Red Pocket offline-kit preflight (READ-ONLY: nothing signed or sent)\n")
	fmt.Printf("  cluster           %s\n", *cluster)
	fmt.Printf("  giver wallet      %s (balance %s)\n", owner, sol(bal.Value))
	fmt.Printf("  envelopes         %d durable nonce accounts, authority = giver wallet\n", *count)
	for i, a := range addrs {
		fmt.Printf("    nonce %d         %s\n", i+1, a)
	}
	fmt.Printf("  rent (refundable) %d x %s = %s  (returned by \"Close nonce accounts\")\n", *count, sol(rent), sol(rent*uint64(*count)))
	fmt.Printf("  network fee       %s (getFeeForMessage, %d signer)\n", sol(feeLamports), tx.Message.Header.NumRequiredSignatures)
	fmt.Printf("  total debit       %s\n", sol(total))
	fmt.Printf("  each gift later   %s fee (paid by the giver, nonce advance in the same tx)\n", sol(5000))
	fmt.Printf("  tx size           %d bytes (limit 1232)\n", len(msg)+1+64*int(tx.Message.Header.NumRequiredSignatures))
	switch {
	case simErr != nil:
		fmt.Printf("  simulation        RPC error: %v\n", simErr)
	case sim.Value.Err != nil:
		fmt.Printf("  simulation        FAILS: %v\n", sim.Value.Err)
		if bal.Value < total {
			fmt.Printf("                    wallet needs at least %s more\n", sol(total-bal.Value))
		}
		os.Exit(2)
	default:
		fmt.Printf("  simulation        OK (%d compute units)\n", deref(sim.Value.UnitsConsumed))
	}
	if simErr == nil && len(sim.Value.Logs) > 0 && os.Getenv("VERBOSE") != "" {
		fmt.Println("  logs:\n    " + strings.Join(sim.Value.Logs, "\n    "))
	}
}

func deref(p *uint64) uint64 {
	if p == nil {
		return 0
	}
	return *p
}

func check(what string, err error) {
	if err != nil {
		fail(what + ": " + err.Error())
	}
}

func fail(msg string) {
	fmt.Fprintln(os.Stderr, msg)
	os.Exit(1)
}
