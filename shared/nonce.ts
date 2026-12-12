// Non-custodial offline kit: the giver's own wallet creates, pays for and later closes its durable nonce accounts.
// Accounts are derived with createAccountWithSeed (base = wallet), so the wallet is the only signer: one MWA
// signature, no extra keypairs, and no server ever holds funds.
import { NONCE_ACCOUNT_LENGTH, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction } from '@solana/web3.js'
import { sha256 } from '@noble/hashes/sha2'
import { MEMO_PROGRAM_ID } from './gift'

export { NONCE_ACCOUNT_LENGTH }
/** Rent-exempt minimum for an 80-byte nonce account at the time of writing (0.00144768 SOL); refreshed from RPC when online. */
export const NONCE_RENT_LAMPORTS_FALLBACK = 1_447_680
/** Signature fee per transaction (one signer). */
export const BASE_FEE_LAMPORTS = 5_000

export const SETUP_MEMO = 'redpocket:nonces'
export const CLOSE_MEMO = 'redpocket:close'

export type NonceSeed = { address: string; seed: string }

const memoIx = (text: string) => new TransactionInstruction({ programId: MEMO_PROGRAM_ID, keys: [], data: Buffer.from(text, 'utf8') })

/** Same as Solana's create_with_seed: sha256(base || seed || owner). Synchronous, so it works offline in the UI. */
export function deriveWithSeed(base: PublicKey, seed: string, owner: PublicKey): PublicKey {
  const seedBytes = new TextEncoder().encode(seed)
  const buf = new Uint8Array(32 + seedBytes.length + 32)
  buf.set(base.toBytes(), 0)
  buf.set(seedBytes, 32)
  buf.set(owner.toBytes(), 32 + seedBytes.length)
  return new PublicKey(sha256(buf))
}

/** Seeds are at most 32 bytes; a random tag keeps a second kit from colliding with the first. */
export function nonceSeeds(wallet: string, count: number, tag: string): NonceSeed[] {
  const base = new PublicKey(wallet)
  return Array.from({ length: count }, (_, i) => {
    const seed = `rp-${tag}-${i}`.slice(0, 32)
    return { seed, address: deriveWithSeed(base, seed, SystemProgram.programId).toBase58() }
  })
}

/** What the giver pays to prepare `count` offline envelopes. Rent comes back when the accounts are closed. */
export function setupCost(count: number, rentLamports: number = NONCE_RENT_LAMPORTS_FALLBACK) {
  const rent = rentLamports * count
  return { rentLamports: rent, feeLamports: BASE_FEE_LAMPORTS, totalLamports: rent + BASE_FEE_LAMPORTS, refundableLamports: rent }
}

/** One transaction, signed only by the wallet: create + initialize `seeds.length` nonce accounts (authority = wallet). */
export function buildNonceSetupTx(p: { wallet: string; seeds: NonceSeed[]; rentLamports: number; blockhash: string }): VersionedTransaction {
  const wallet = new PublicKey(p.wallet)
  const ixs: TransactionInstruction[] = []
  for (const s of p.seeds) {
    const nonce = new PublicKey(s.address)
    ixs.push(
      SystemProgram.createAccountWithSeed({
        fromPubkey: wallet,
        newAccountPubkey: nonce,
        basePubkey: wallet,
        seed: s.seed,
        lamports: p.rentLamports,
        space: NONCE_ACCOUNT_LENGTH,
        programId: SystemProgram.programId,
      }),
      SystemProgram.nonceInitialize({ noncePubkey: nonce, authorizedPubkey: wallet }),
    )
  }
  ixs.push(memoIx(SETUP_MEMO))
  const msg = new TransactionMessage({ payerKey: wallet, recentBlockhash: p.blockhash, instructions: ixs }).compileToLegacyMessage()
  return new VersionedTransaction(msg)
}

/** Close nonce accounts by withdrawing every lamport back to the wallet. The rent is refunded. */
export function buildNonceCloseTx(p: { wallet: string; accounts: { address: string; lamports: number }[]; blockhash: string }): VersionedTransaction {
  const wallet = new PublicKey(p.wallet)
  const ixs: TransactionInstruction[] = p.accounts.map((a) =>
    SystemProgram.nonceWithdraw({ noncePubkey: new PublicKey(a.address), authorizedPubkey: wallet, toPubkey: wallet, lamports: a.lamports }),
  )
  ixs.push(memoIx(CLOSE_MEMO))
  const msg = new TransactionMessage({ payerKey: wallet, recentBlockhash: p.blockhash, instructions: ixs }).compileToLegacyMessage()
  return new VersionedTransaction(msg)
}
