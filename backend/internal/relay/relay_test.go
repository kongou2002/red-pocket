package relay

import (
	"strings"
	"testing"
	"time"

	"github.com/gagliardetto/solana-go"
	"github.com/gagliardetto/solana-go/programs/system"
)

func signed(t *testing.T, ixs []solana.Instruction, signers ...solana.PrivateKey) string {
	t.Helper()
	tx, err := solana.NewTransaction(ixs, solana.Hash{1}, solana.TransactionPayer(signers[0].PublicKey()))
	if err != nil {
		t.Fatal(err)
	}
	keys := map[solana.PublicKey]*solana.PrivateKey{}
	for i := range signers {
		keys[signers[i].PublicKey()] = &signers[i]
	}
	if _, err := tx.PartialSign(func(k solana.PublicKey) *solana.PrivateKey { return keys[k] }); err != nil {
		t.Fatal(err)
	}
	b, _ := tx.ToBase64()
	return b
}

func memo(s string) solana.Instruction {
	return solana.NewInstruction(solana.MemoProgramID, solana.AccountMetaSlice{}, []byte(s))
}

func TestValidateTx(t *testing.T) {
	w := solana.NewWallet().PrivateKey
	to := solana.NewWallet().PublicKey()
	transfer := system.NewTransferInstruction(1000, w.PublicKey(), to).Build()
	advance := system.NewAdvanceNonceAccountInstruction(solana.NewWallet().PublicKey(), solana.SysVarRecentBlockHashesPubkey, w.PublicKey()).Build()

	ok := signed(t, []solana.Instruction{advance, transfer, memo("redpocket:v1 usd=1.00 rate=57.5 snap=" + strings.Repeat("a", 32))}, w)
	if _, err := ValidateTx(ok); err != nil {
		t.Fatalf("genuine gift rejected: %v", err)
	}
	if _, err := ValidateTx(signed(t, []solana.Instruction{transfer, memo("redpocket:close")}, w)); err != nil {
		t.Fatalf("kit close rejected: %v", err)
	}
	cases := map[string]string{
		"no memo":          signed(t, []solana.Instruction{transfer}, w),
		"foreign memo":     signed(t, []solana.Instruction{transfer, memo("hello")}, w),
		"foreign program":  signed(t, []solana.Instruction{transfer, memo("redpocket:v1"), solana.NewInstruction(solana.MustPublicKeyFromBase58("4h1gg4BpPJezc71fKt9uh8xXFrLzYVbsBZTGudzxSwCr"), nil, []byte{5})}, w),
		"not base64":       "%%%",
		"oversize":         strings.Repeat("A", 2000),
	}
	faucet := solana.MustPublicKeyFromBase58("4h1gg4BpPJezc71fKt9uh8xXFrLzYVbsBZTGudzxSwCr")
	if _, err := ValidateTx(cases["foreign program"], faucet); err != nil {
		t.Errorf("devnet extra program not honoured: %v", err)
	}
	for name, enc := range cases {
		if _, err := ValidateTx(enc); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
	// Tampered after signing: memo byte flipped.
	b := []byte(ok)
	b[len(b)-8] ^= 1
	if _, err := ValidateTx(string(b)); err == nil {
		t.Error("tampered tx accepted")
	}
}

func TestLimiter(t *testing.T) {
	l := NewLimiter(2, time.Minute)
	if !l.Allow("a") || !l.Allow("a") || l.Allow("a") {
		t.Fatal("limit of 2 not enforced")
	}
	if !l.Allow("b") {
		t.Fatal("keys must be independent")
	}
}
