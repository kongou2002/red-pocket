// Lucky pocket transactions. The pocket is an ephemeral keypair on the host's phone:
//  - setup (online, host signs once): fund the pocket with the coin + fees, hand N of the host's durable nonces to
//    the pocket key (nonceAuthorize), and commit to the draw in the memo;
//  - payouts (offline, pocket key signs, no wallet prompt): ordinary Red Pocket gift transactions from the pocket;
//  - end (online, pocket key signs): return what is left to the host and reveal the seed.
import { createAssociatedTokenAccountIdempotentInstruction, createCloseAccountInstruction, createTransferCheckedInstruction, getAssociatedTokenAddressSync } from '@solana/spl-token'
import { PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction } from '@solana/web3.js'
import { MEMO_PROGRAM_ID } from './gift'

/** Rent for one associated token account (165 bytes). Each payout may create the joiner's ATA, paid by the pocket. */
export const ATA_RENT_LAMPORTS = 2_039_280
/** A system account holding lamports must stay rent-exempt. */
export const SYSTEM_RENT_EXEMPT_LAMPORTS = 890_880
export const FEE_LAMPORTS = 5_000

const memoIx = (text: string) => new TransactionInstruction({ programId: MEMO_PROGRAM_ID, keys: [], data: Buffer.from(text, 'utf8') })

/** Lamports the pocket needs for N payouts plus the end transaction (and the SOL itself for a SOL pocket). */
export function pocketLamports(p: { n: number; native: boolean; totalRaw: bigint }): bigint {
  const perPayout = BigInt(FEE_LAMPORTS + (p.native ? 0 : ATA_RENT_LAMPORTS))
  return BigInt(SYSTEM_RENT_EXEMPT_LAMPORTS) + perPayout * BigInt(p.n) + BigInt(FEE_LAMPORTS * 2) + (p.native ? p.totalRaw : 0n)
}

export function buildPocketSetupTx(p: {
  host: string
  pocket: string
  mint: string // 'native' for SOL
  decimals: number
  totalRaw: bigint
  n: number
  nonces: string[] // host-owned durable nonce accounts handed to the pocket
  memo: string
  blockhash: string
}): VersionedTransaction {
  const host = new PublicKey(p.host)
  const pocket = new PublicKey(p.pocket)
  const native = p.mint === 'native'
  const ixs: TransactionInstruction[] = [SystemProgram.transfer({ fromPubkey: host, toPubkey: pocket, lamports: pocketLamports({ n: p.n, native, totalRaw: p.totalRaw }) })]
  if (!native) {
    const mint = new PublicKey(p.mint)
    const src = getAssociatedTokenAddressSync(mint, host, true)
    const dst = getAssociatedTokenAddressSync(mint, pocket, true)
    ixs.push(createAssociatedTokenAccountIdempotentInstruction(host, dst, pocket, mint), createTransferCheckedInstruction(src, mint, dst, host, p.totalRaw, p.decimals))
  }
  for (const n of p.nonces) ixs.push(SystemProgram.nonceAuthorize({ noncePubkey: new PublicKey(n), authorizedPubkey: host, newAuthorizedPubkey: pocket }))
  ixs.push(memoIx(p.memo))
  const msg = new TransactionMessage({ payerKey: host, recentBlockhash: p.blockhash, instructions: ixs }).compileToLegacyMessage()
  return new VersionedTransaction(msg)
}

/**
 * Return what the pocket no longer needs to the host: nonce accounts that are free (their payout settled, or never
 * used), the coin beyond what unsettled payouts still need, and spare lamports. Signed by the pocket key.
 */
export function buildPocketEndTx(p: {
  host: string
  pocket: string
  mint: string
  decimals: number
  refundRaw: bigint // coin to return (all of it when nothing is pending)
  closeTokenAccount: boolean
  freeNonces: { address: string; lamports: number }[]
  refundLamports: bigint
  memo: string
  blockhash: string
}): VersionedTransaction {
  const host = new PublicKey(p.host)
  const pocket = new PublicKey(p.pocket)
  const ixs: TransactionInstruction[] = []
  for (const n of p.freeNonces) ixs.push(SystemProgram.nonceWithdraw({ noncePubkey: new PublicKey(n.address), authorizedPubkey: pocket, toPubkey: host, lamports: n.lamports }))
  if (p.mint !== 'native') {
    const mint = new PublicKey(p.mint)
    const src = getAssociatedTokenAddressSync(mint, pocket, true)
    const dst = getAssociatedTokenAddressSync(mint, host, true)
    if (p.refundRaw > 0n) ixs.push(createAssociatedTokenAccountIdempotentInstruction(pocket, dst, host, mint), createTransferCheckedInstruction(src, mint, dst, pocket, p.refundRaw, p.decimals))
    if (p.closeTokenAccount) ixs.push(createCloseAccountInstruction(src, host, pocket))
  }
  if (p.refundLamports > 0n) ixs.push(SystemProgram.transfer({ fromPubkey: pocket, toPubkey: host, lamports: p.refundLamports }))
  ixs.push(memoIx(p.memo))
  const msg = new TransactionMessage({ payerKey: pocket, recentBlockhash: p.blockhash, instructions: ixs }).compileToLegacyMessage()
  return new VersionedTransaction(msg)
}
