// Package venue sponsors offline readiness on devnet: durable nonce accounts (authority = the giver's wallet)
// and a setup transaction the giver signs through MWA. The venue never touches gifts themselves.
package venue

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"time"

	"github.com/gagliardetto/solana-go"
	computebudget "github.com/gagliardetto/solana-go/programs/compute-budget"
	"github.com/gagliardetto/solana-go/programs/system"
	"github.com/gagliardetto/solana-go/rpc"
)

// Public devnet addresses shared with the app (shared/tokens.ts).
var (
	TestUSDCMint   = solana.MustPublicKeyFromBase58("EFro9X1hsDcxiGkefaUKZraSDdSXwQP77Yn42aTSrTgS")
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

func (v *Venue) sendAndConfirm(ctx context.Context, b *Built) (solana.Signature, error) {
	retries := uint(5)
	sig, err := v.RPC.SendTransactionWithOpts(ctx, b.Tx, rpc.TransactionOpts{PreflightCommitment: rpc.CommitmentConfirmed, MaxRetries: &retries})
	if err != nil {
		return sig, err
	}
	deadline := time.Now().Add(60 * time.Second)
	for time.Now().Before(deadline) {
		st, err := v.RPC.GetSignatureStatuses(ctx, false, sig)
		if err == nil && len(st.Value) == 1 && st.Value[0] != nil {
			s := st.Value[0]
			if s.Err != nil {
				return sig, fmt.Errorf("transaction %s failed: %v", sig, s.Err)
			}
			if s.ConfirmationStatus == rpc.ConfirmationStatusConfirmed || s.ConfirmationStatus == rpc.ConfirmationStatusFinalized {
				return sig, nil
			}
		}
		select {
		case <-ctx.Done():
			return sig, ctx.Err()
		case <-time.After(time.Second):
		}
	}
	return sig, fmt.Errorf("transaction %s not confirmed in 60s", sig)
}

// CreateNonceAccounts creates count durable nonce accounts whose authority is wallet. The venue pays rent.
// Only the wallet can advance them, so only the wallet can sign gifts that use them.
func (v *Venue) CreateNonceAccounts(ctx context.Context, wallet solana.PublicKey, count int) (string, []string, error) {
	rent, err := v.RPC.GetMinimumBalanceForRentExemption(ctx, NonceAccountSz, rpc.CommitmentConfirmed)
	if err != nil {
		return "", nil, err
	}
	var ixs []solana.Instruction
	var keys []solana.PrivateKey
	var accounts []string
	for i := 0; i < count; i++ {
		k, err := solana.NewRandomPrivateKey()
		if err != nil {
			return "", nil, err
		}
		keys = append(keys, k)
		accounts = append(accounts, k.PublicKey().String())
		ixs = append(ixs,
			system.NewCreateAccountInstruction(rent, NonceAccountSz, solana.SystemProgramID, v.Pubkey(), k.PublicKey()).Build(),
			system.NewInitializeNonceAccountInstruction(wallet, k.PublicKey(), solana.SysVarRecentBlockHashesPubkey, solana.SysVarRentPubkey).Build(),
		)
	}
	ixs = append(ixs, memoIx("redpocket:nonces"))
	b, err := v.compile(ctx, ixs, keys...)
	if err != nil {
		return "", nil, err
	}
	sig, err := v.sendAndConfirm(ctx, b)
	if err != nil {
		return "", nil, err
	}
	return sig.String(), accounts, nil
}

// BuildSetupTx is what the giver signs through MWA: a devnet SOL grant, the test-USDC faucet (the wallet is the
// faucet's required signer) and a memo signed by the wallet. The venue pays the fee and signs first.
func (v *Venue) BuildSetupTx(ctx context.Context, wallet solana.PublicKey, solLamports uint64) (*Built, error) {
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
	return v.compile(ctx, []solana.Instruction{
		system.NewTransferInstruction(solLamports, v.Pubkey(), wallet).Build(),
		ataIdempotent,
		faucet,
		memoIx("redpocket:setup", wallet),
	})
}
