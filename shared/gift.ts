// Offline red envelopes: durable-nonce gift transactions and the relay packet that carries them.
// Shared by the app (build at the tap, verify at every hop) and the tests.
import { ed25519 } from '@noble/curves/ed25519'
import { sha256 } from '@noble/hashes/sha2'
import { bytesToHex } from '@noble/hashes/utils'
import { PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction } from '@solana/web3.js'
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token'
import bs58 from 'bs58'
import { verifyPassport, type Passport, type Signed, type TokenEntry } from './passport'
import type { Cluster } from './tokens'

export const MEMO_PROGRAM_ID = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr')
const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
const SYSTEM_PROGRAM = '11111111111111111111111111111111'
export const DEFAULT_TTL = 8 // max relay hops after the receiver
export const MAX_PACKET_AGE_SEC = 72 * 3600 // relays drop packets older than this
/** Offline gifts can be double-spent until they settle, so one offline envelope is capped. */
export const OFFLINE_CAP_USD = 50
/** A snapshot older than this (vs the packet's createdAt) is flagged: the giver used a stale price. */
export const MAX_SNAPSHOT_LAG_SEC = 6 * 3600
/** createdAt more than this far in the future is flagged: the giver's clock is wrong or it was forged. */
export const MAX_FUTURE_SEC = 10 * 60

const enc = new TextEncoder()
export const toB64 = (u8: Uint8Array): string =>
  typeof Buffer !== 'undefined' ? Buffer.from(u8).toString('base64') : btoa(String.fromCharCode(...u8))
export const fromB64 = (s: string): Uint8Array =>
  typeof Buffer !== 'undefined' ? new Uint8Array(Buffer.from(s, 'base64')) : Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

export type GiftMemo = { usd: number; rateStr: string; rate: number; snap: string; msg: string }

export type Transfer =
  | { kind: 'sol'; mint: 'native'; source: string; destination: string; toOwner: string; amountRaw: bigint }
  | { kind: 'spl'; mint: string; source: string; destination: string; authority: string; amountRaw: bigint; decimals: number }

export type GiftInfo = {
  ok: boolean
  errors: string[]
  signature: string
  payer: string
  nonceAccount: string | null
  nonceValue: string
  transfer: Transfer | null
  memo: GiftMemo | null
  memoText: string | null
}

/**
 * One hop: a random token chosen by the phone that carried it (per packet, per hop), never a name or a radio id.
 * Each phone remembers only its own tokens, so relays learn how many phones carried a packet, not which ones.
 */
export type Hop = { tok: string; online: boolean; at: number }
/** Only the giver's display name travels (the receiver should see who gave). Wallets are in the signed tx. */
export type PartyRef = { name?: string }

/** Relay packet: the money and the price that priced it, travelling together. */
export type Packet = {
  v: 2
  id: string
  /** Which chain the signed transaction is for; relays settle it there. Missing means devnet (v1 packets). */
  cluster?: Cluster
  signedTx: string
  priceSnapshot: Signed
  hopPath: Hop[]
  ttl: number
  createdAt: number
  latestQuote?: Signed
  meta: { from?: PartyRef; symbol?: string }
}

export const PACKET_VERSION = 2

/** Random hop token (16 hex chars). */
export function hopToken(rand: (n: number) => Uint8Array): string {
  return Array.from(rand(8), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Strip anything a relay should not learn or forward: names in hops, wallets in meta, unknown fields. */
export function sanitizePacket(p: Packet): Packet {
  return {
    v: 2,
    id: p.id,
    cluster: p.cluster,
    signedTx: p.signedTx,
    priceSnapshot: p.priceSnapshot,
    latestQuote: p.latestQuote,
    hopPath: (p.hopPath ?? []).slice(0, 16).map((h) => ({ tok: String(h.tok ?? '').slice(0, 16), online: !!h.online, at: Number(h.at) || 0 })),
    ttl: p.ttl,
    createdAt: p.createdAt,
    meta: { from: p.meta?.from?.name ? { name: String(p.meta.from.name).slice(0, 24) } : undefined, symbol: p.meta?.symbol },
  }
}

/** First 16 bytes (hex) of sha256 over the signed snapshot body: the on-chain price commitment. */
export function snapshotHash(signedPassport: Pick<Signed, 'body'>): string {
  return bytesToHex(sha256(enc.encode(signedPassport.body))).slice(0, 32)
}

/** Token/USD price as committed in the memo: 8 significant digits, never exponent notation. */
export function fmtRate(price: number): string {
  const s = String(Number(Number(price).toPrecision(8)))
  return s.includes('e') ? Number(price).toFixed(12).replace(/0+$/, '') : s
}

/** "redpocket:v1 usd=10.00 rate=<token/USD> snap=<hex> msg=<greeting>" */
export function giftMemo({ usd, rate, snap, msg }: { usd: number; rate: number; snap: string; msg?: string }): string {
  const clean = (msg ?? '').replace(/[^\x20-\x7E]/g, '').slice(0, 60)
  return `redpocket:v1 usd=${Number(usd).toFixed(2)} rate=${fmtRate(rate)} snap=${snap}${clean ? ` msg=${clean}` : ''}`
}

export function parseGiftMemo(text: string | null | undefined): GiftMemo | null {
  const m = /^redpocket:v1 usd=(\d+\.\d{2}) rate=([0-9.]+) snap=([0-9a-f]{32})(?: msg=(.*))?$/.exec(text ?? '')
  return m ? { usd: Number(m[1]), rateStr: m[2], rate: Number(m[2]), snap: m[3], msg: m[4] ?? '' } : null
}

/**
 * Build the gift transaction offline. The recent blockhash is the durable nonce value, and the first
 * instruction advances that nonce, so the transaction never expires but can execute at most once.
 */
export function buildGiftTx(p: {
  from: string
  to: string
  /** 'native' for SOL, otherwise the SPL mint on the target cluster */
  mint: string
  decimals: number
  amountRaw: bigint | number | string
  nonceAccount: string
  nonceValue: string
  memo: string
}): VersionedTransaction {
  const fromPk = new PublicKey(p.from)
  const toPk = new PublicKey(p.to)
  const ixs: TransactionInstruction[] = [
    SystemProgram.nonceAdvance({ noncePubkey: new PublicKey(p.nonceAccount), authorizedPubkey: fromPk }),
  ]
  if (p.mint === 'native') {
    ixs.push(SystemProgram.transfer({ fromPubkey: fromPk, toPubkey: toPk, lamports: BigInt(p.amountRaw) }))
  } else {
    const mint = new PublicKey(p.mint)
    const src = getAssociatedTokenAddressSync(mint, fromPk, true)
    const dst = getAssociatedTokenAddressSync(mint, toPk, true)
    ixs.push(
      createAssociatedTokenAccountIdempotentInstruction(fromPk, dst, toPk, mint),
      createTransferCheckedInstruction(src, mint, dst, fromPk, BigInt(p.amountRaw), p.decimals),
    )
  }
  ixs.push(new TransactionInstruction({ programId: MEMO_PROGRAM_ID, keys: [], data: Buffer.from(p.memo, 'utf8') }))
  const message = new TransactionMessage({ payerKey: fromPk, recentBlockhash: p.nonceValue, instructions: ixs }).compileToLegacyMessage()
  return new VersionedTransaction(message)
}

function readU64LE(bytes: Uint8Array, off: number): bigint {
  let v = 0n
  for (let i = 7; i >= 0; i--) v = (v << 8n) | BigInt(bytes[off + i])
  return v
}

/** Decode and verify a signed gift transaction without any network access. */
export function inspectGiftTx(signedTxB64: string): GiftInfo {
  const tx = VersionedTransaction.deserialize(fromB64(signedTxB64))
  const msg = tx.message
  const keys = msg.staticAccountKeys.map((k) => k.toBase58())
  const msgBytes = msg.serialize()
  const payer = keys[0]
  const errors: string[] = []
  for (let i = 0; i < msg.header.numRequiredSignatures; i++) {
    if (!ed25519.verify(new Uint8Array(tx.signatures[i]), new Uint8Array(msgBytes), bs58.decode(keys[i]))) errors.push(`missing or invalid signature for ${keys[i]}`)
  }
  const ixs = msg.compiledInstructions.map((ix) => ({
    program: keys[ix.programIdIndex],
    accounts: ix.accountKeyIndexes.map((i) => keys[i]),
    data: ix.data,
  }))
  const first = ixs[0]
  let nonceAccount: string | null = null
  // SystemInstruction::AdvanceNonceAccount = 4 (u32 LE)
  if (first && first.program === SYSTEM_PROGRAM && first.data.length === 4 && first.data[0] === 4) nonceAccount = first.accounts[0]
  else errors.push('first instruction is not a durable nonce advance')

  let transfer: Transfer | null = null
  for (const ix of ixs.slice(1)) {
    if (ix.program === SYSTEM_PROGRAM && ix.data[0] === 2 && ix.data.length === 12) {
      transfer = { kind: 'sol', mint: 'native', source: ix.accounts[0], destination: ix.accounts[1], toOwner: ix.accounts[1], amountRaw: readU64LE(ix.data, 4) }
    }
    if (ix.program === TOKEN_PROGRAM && ix.data[0] === 12) {
      transfer = {
        kind: 'spl',
        source: ix.accounts[0],
        mint: ix.accounts[1],
        destination: ix.accounts[2],
        authority: ix.accounts[3],
        amountRaw: readU64LE(ix.data, 1),
        decimals: ix.data[9],
      }
    }
  }
  if (!transfer) errors.push('no transfer found')
  const memoIx = ixs.find((ix) => ix.program === MEMO_PROGRAM_ID.toBase58())
  const memoText = memoIx ? new TextDecoder().decode(memoIx.data) : null
  const memo = parseGiftMemo(memoText)
  if (!memo) errors.push('missing redpocket:v1 memo')
  const signature = bs58.encode(tx.signatures[0])
  return { ok: errors.length === 0, errors, signature, payer, nonceAccount, nonceValue: msg.recentBlockhash, transfer, memo, memoText }
}

/** Does this transfer pay `owner`? (SPL: destination must be owner's associated token account.) */
export function paysOwner(transfer: Transfer | null | undefined, owner: string): boolean {
  if (!transfer) return false
  if (transfer.kind === 'sol') return transfer.destination === owner
  const ataAddr = getAssociatedTokenAddressSync(new PublicKey(transfer.mint), new PublicKey(owner), true).toBase58()
  return transfer.destination === ataAddr
}

/** Wrap a signed gift and the snapshot that priced it into a relay packet. */
export function makePacket(p: { signedTx: string; priceSnapshot: Signed; from?: PartyRef; to?: unknown; symbol?: string; cluster?: Cluster }): Packet {
  const info = inspectGiftTx(p.signedTx)
  return {
    v: 2,
    id: info.signature,
    cluster: p.cluster ?? 'devnet',
    signedTx: p.signedTx,
    priceSnapshot: p.priceSnapshot,
    hopPath: [],
    ttl: DEFAULT_TTL,
    createdAt: Math.floor(Date.now() / 1000),
    meta: { from: p.from?.name ? { name: p.from.name } : undefined, symbol: p.symbol },
  }
}

/** `flags` are non-fatal warnings the UI shows (over the offline cap, stale price, clock in the future). */
export type PacketCheck = { ok: boolean; errors: string[]; flags: string[]; gift: GiftInfo | null; snapshot: Passport | null; latest: Passport | null }

/**
 * What every hop runs before storing or forwarding a packet. Forged or mismatched packets are dropped.
 * Returns the decoded gift so the hop can show its USD value.
 */
export function verifyPacket(
  packet: Pick<Packet, 'id' | 'signedTx' | 'priceSnapshot' | 'ttl' | 'createdAt' | 'latestQuote'>,
  nowSec: number = Math.floor(Date.now() / 1000),
  pinned?: string,
): PacketCheck {
  const errors: string[] = []
  const flags: string[] = []
  let gift: GiftInfo | null = null
  try {
    gift = inspectGiftTx(packet.signedTx)
    errors.push(...gift.errors)
    if (gift.signature !== packet.id) errors.push('packet id does not match the transaction signature')
  } catch (e: any) {
    errors.push(`undecodable transaction: ${e?.message ?? e}`)
  }
  const snap = verifyPassport(packet.priceSnapshot, pinned)
  if (!snap.ok) errors.push(`price snapshot: ${snap.error}`)
  if (snap.ok && gift?.memo) {
    if (snapshotHash(packet.priceSnapshot) !== gift.memo.snap) errors.push('price snapshot does not match the on-chain memo commitment')
    const entry = entryForMint(snap.passport.tokens, gift?.transfer?.mint)
    if (!entry) errors.push('snapshot does not price the gifted token')
    else if (fmtRate(entry.priceUsd) !== gift.memo.rateStr) errors.push('memo rate does not match the snapshot')
    else if (gift.transfer) {
      // The USD label is the sender's claim: it must equal amount x committed rate (within max($0.01, 1%)).
      const usd = (Number(gift.transfer.amountRaw) / 10 ** entry.decimals) * entry.priceUsd
      if (!usdMatches(gift.memo.usd, usd)) errors.push(`memo says $${gift.memo.usd.toFixed(2)} but the transfer is worth $${usd.toFixed(2)}`)
      if (usd > OFFLINE_CAP_USD + 0.01) flags.push(`over the $${OFFLINE_CAP_USD} offline limit`)
    }
    if ((packet.createdAt ?? 0) - snap.passport.fetchedAt > MAX_SNAPSHOT_LAG_SEC) flags.push('price was more than 6 h old when it was given')
  }
  if ((packet.createdAt ?? 0) - nowSec > MAX_FUTURE_SEC) flags.push("created in the future (giver's clock is off)")
  let latest: Passport | null = null
  if (packet.latestQuote) {
    const l = verifyPassport(packet.latestQuote, pinned)
    if (l.ok) latest = l.passport
    else errors.push(`latest quote: ${l.error}`) // a bad latestQuote is dropped by the caller, not fatal
  }
  if (!(packet.ttl >= 0)) errors.push('ttl exhausted')
  if (nowSec - (packet.createdAt ?? 0) > MAX_PACKET_AGE_SEC) errors.push('packet too old')
  const fatal = errors.filter((e) => !e.startsWith('latest quote'))
  return { ok: fatal.length === 0, errors, flags, gift, snapshot: snap.ok ? snap.passport : null, latest }
}

/**
 * Two held packets spending the same durable nonce (same nonce account + value) with different signatures: only one
 * can ever land, so the giver signed the same money twice. Returns the ids of every packet involved.
 */
export function doubleSigned(packets: { id: string; nonceAccount: string | null; nonceValue: string }[]): Set<string> {
  const seen = new Map<string, string[]>()
  for (const p of packets) {
    if (!p.nonceAccount) continue
    const k = `${p.nonceAccount}:${p.nonceValue}`
    const ids = seen.get(k) ?? []
    if (!ids.includes(p.id)) ids.push(p.id)
    seen.set(k, ids)
  }
  const out = new Set<string>()
  for (const ids of seen.values()) if (ids.length > 1) ids.forEach((i) => out.add(i))
  return out
}

/** The memo's USD label vs the value the transfer actually carries at the committed rate. */
export function usdMatches(memoUsd: number, actualUsd: number): boolean {
  return Math.abs(memoUsd - actualUsd) <= Math.max(0.01, 0.01 * actualUsd)
}

/** Passport entry for a transfer mint: SOL ('native'), test USDC on devnet or real USDC on mainnet. */
export function entryForMint(tokens: TokenEntry[], mint: string | undefined): TokenEntry | undefined {
  if (!mint) return undefined
  return tokens.find((t) => t.devnetMint === mint || (t.devnetMint !== 'native' && t.mainnetMint === mint))
}

export type GiftValue = { symbol: string; amount: number; usd: number; fetchedAt: number; entry: TokenEntry }

/** USD value of a gift from a passport, using the token entry for its devnet mint. */
export function giftValue(gift: Pick<GiftInfo, 'transfer'> | null | undefined, passport: Passport | null | undefined): GiftValue | null {
  if (!gift?.transfer || !passport) return null
  const entry = entryForMint(passport.tokens, gift.transfer.mint)
  if (!entry || !(entry.priceUsd > 0)) return null
  const amount = Number(gift.transfer.amountRaw) / 10 ** entry.decimals
  return { symbol: entry.symbol, amount, usd: amount * entry.priceUsd, fetchedAt: passport.fetchedAt, entry }
}
