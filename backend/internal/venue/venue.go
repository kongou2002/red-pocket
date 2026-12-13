// Package venue is the DEVNET-ONLY test faucet: a devnet SOL grant plus the shared test-USDC faucet, in one
// transaction the giver co-signs through MWA. It is never configured for mainnet, where the API holds no funds.
package venue

import (
	"context"
	"encoding/json"
	"fmt"
	"os"

	"github.com/gagliardetto/solana-go"
	computebudget "github.com/gagliardetto/solana-go/programs/compute-budget"
	"github.com/gagliardetto/solana-go/programs/system"
	"github.com/gagliardetto/solana-go/programs/token"
	"github.com/gagliardetto/solana-go/rpc"
)

// Public devnet addresses shared with the app (shared/tokens.ts).
var (
	TestUSDCMint = solana.MustPublicKeyFromBase58("EFro9X1hsDcxiGkefaUKZraSDdSXwQP77Yn42aTSrTgS")
	// Test meme coins (venue is the mint authority): what one faucet grant mints of each.
	MemeGrants = []struct {
		Mint   solana.PublicKey
		Amount uint64
	}{
		{solana.MustPublicKeyFromBase58("5zGNxBZs2QovfNsbovKRoR9R7BHjwxYLftsDm74SEr6H"), 2_000_000 * 100_000}, // 2M test BONK (5 decimals)
		{solana.MustPublicKeyFromBase58("4yKhyBszmTZGGUmpvLX4W7dFeKvYQWvzgRszcM3RoZFe"), 20 * 1_000_000},      // 20 test WIF (6 decimals)
	}
	FaucetProgram  = solana.MustPublicKeyFromBase58("4h1gg4BpPJezc71fKt9uh8xXFrLzYVbsBZTGudzxSwCr")
	NonceAccountSz = uint64(80)
)

// Venue holds the fee-payer key and an RPC client.
type Venue struct {
	Key solana.PrivateKey
	RPC *rpc.Client
}

// LoadKeypair reads a Solana CLI keypair file (JSON array of 64 bytes). Never logs contents.
func LoadKeypair(path string) (solana.PrivateKey, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var b []byte
	var ints []int
	if err := json.Unmarshal(raw, &ints); err != nil {
		return nil, fmt.Errorf("keypair %s: not a JSON byte array", path)
	}
	for _, v := range ints {
		b = append(b, byte(v))
	}
	if len(b) != 64 {
		return nil, fmt.Errorf("keypair %s: want 64 bytes, got %d", path, len(b))
	}
	return solana.PrivateKey(b), nil
}

// Pubkey is the venue address.
func (v *Venue) Pubkey() solana.PublicKey { return v.Key.PublicKey() }

// Balance returns the venue's devnet SOL balance.
func (v *Venue) Balance(ctx context.Context) (float64, error) {
	r, err := v.RPC.GetBalance(ctx, v.Pubkey(), rpc.CommitmentConfirmed)
	if err != nil {
		return 0, err
	}
	return float64(r.Value) / 1e9, nil
}

// Built is a compiled, venue-signed legacy transaction.
type Built struct {
	Tx                   *solana.Transaction
	Base64               string
	LastValidBlockHeight uint64
}

func memoIx(text string, signers ...solana.PublicKey) solana.Instruction {
	metas := solana.AccountMetaSlice{}
	for _, s := range signers {
		metas = append(metas, solana.NewAccountMeta(s, false, true))
	}
	return solana.NewInstruction(solana.MemoProgramID, metas, []byte(text))
}

// compile builds a venue-paid legacy transaction with a priority fee and signs it with the venue plus extra keys.
// Signers not provided here (the giver's wallet) are left empty for MWA to fill.
func (v *Venue) compile(ctx context.Context, ixs []solana.Instruction, extra ...solana.PrivateKey) (*Built, error) {
	bh, err := v.RPC.GetLatestBlockhash(ctx, rpc.CommitmentConfirmed)
	if err != nil {
		return nil, err
	}
	all := append([]solana.Instruction{computebudget.NewSetComputeUnitPriceInstruction(5_000).Build()}, ixs...)
	tx, err := solana.NewTransaction(all, bh.Value.Blockhash, solana.TransactionPayer(v.Pubkey()))
	if err != nil {
		return nil, err
	}
	keys := map[solana.PublicKey]*solana.PrivateKey{v.Pubkey(): &v.Key}
	for i := range extra {
		keys[extra[i].PublicKey()] = &extra[i]
	}
	if _, err := tx.PartialSign(func(k solana.PublicKey) *solana.PrivateKey { return keys[k] }); err != nil {
		return nil, err
	}
	b64, err := tx.ToBase64()
	if err != nil {
		return nil, err
	}
	return &Built{Tx: tx, Base64: b64, LastValidBlockHeight: bh.Value.LastValidBlockHeight}, nil
}

// BuildDevnetFundTx is what the giver co-signs through MWA on devnet: a test-SOL grant, the test-USDC faucet (the
// wallet is the faucet's required signer) and a memo signed by the wallet. The venue pays the fee and signs first.
func (v *Venue) BuildDevnetFundTx(ctx context.Context, wallet solana.PublicKey, solLamports uint64) (*Built, error) {
	dest, _, err := solana.FindAssociatedTokenAddress(wallet, TestUSDCMint)
	if err != nil {
		return nil, err
	}
	mintAuthority, _, err := solana.FindProgramAddress([][]byte{[]byte("mint-authority")}, FaucetProgram)
	if err != nil {
		return nil, err
	}
	ataIdempotent := solana.NewInstruction(solana.SPLAssociatedTokenAccountProgramID, solana.AccountMetaSlice{
		solana.NewAccountMeta(v.Pubkey(), true, true),
		solana.NewAccountMeta(dest, true, false),
		solana.NewAccountMeta(wallet, false, false),
		solana.NewAccountMeta(TestUSDCMint, false, false),
		solana.NewAccountMeta(solana.SystemProgramID, false, false),
		solana.NewAccountMeta(solana.TokenProgramID, false, false),
	}, []byte{1})
	faucet := solana.NewInstruction(FaucetProgram, solana.AccountMetaSlice{
		solana.NewAccountMeta(wallet, false, true),
		solana.NewAccountMeta(TestUSDCMint, true, false),
		solana.NewAccountMeta(dest, true, false),
		solana.NewAccountMeta(mintAuthority, false, false),
		solana.NewAccountMeta(solana.TokenProgramID, false, false),
	}, []byte{5})
	ixs := []solana.Instruction{
		system.NewTransferInstruction(solLamports, v.Pubkey(), wallet).Build(),
		ataIdempotent,
		faucet,
	}
	for _, g := range MemeGrants {
		ata, _, err := solana.FindAssociatedTokenAddress(wallet, g.Mint)
		if err != nil {
			return nil, err
		}
		ixs = append(ixs,
			solana.NewInstruction(solana.SPLAssociatedTokenAccountProgramID, solana.AccountMetaSlice{
				solana.NewAccountMeta(v.Pubkey(), true, true),
				solana.NewAccountMeta(ata, true, false),
				solana.NewAccountMeta(wallet, false, false),
				solana.NewAccountMeta(g.Mint, false, false),
				solana.NewAccountMeta(solana.SystemProgramID, false, false),
				solana.NewAccountMeta(solana.TokenProgramID, false, false),
			}, []byte{1}),
			token.NewMintToInstruction(g.Amount, g.Mint, ata, v.Pubkey(), nil).Build(),
		)
	}
	ixs = append(ixs, memoIx("redpocket:devnet-fund", wallet))
	return v.compile(ctx, ixs)
}
