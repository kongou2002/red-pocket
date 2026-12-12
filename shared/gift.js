// Offline red envelopes: durable-nonce gift transactions and the relay packet that carries them.
// Shared by the app (build at the tap, verify at every hop) and node tests.
import { ed25519 } from '@noble/curves/ed25519'
import { sha256 } from '@noble/hashes/sha2'
import { bytesToHex } from '@noble/hashes/utils'
import {
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js'
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token'
import bs58 from 'bs58'
import { verifyPassport } from './passport.js'

export const MEMO_PROGRAM_ID = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr')
const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
const SYSTEM_PROGRAM = '11111111111111111111111111111111'
export const DEFAULT_TTL = 8 // max relay hops after the receiver
export const MAX_PACKET_AGE_SEC = 72 * 3600 // relays drop packets older than this

const enc = new TextEncoder()
const toB64 = (u8) => (typeof Buffer !== 'undefined' ? Buffer.from(u8).toString('base64') : btoa(String.fromCharCode(...u8)))
const fromB64 = (s) =>
  typeof Buffer !== 'undefined' ? new Uint8Array(Buffer.from(s, 'base64')) : Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

/** First 16 bytes (hex) of sha256 over the signed snapshot body: the on-chain price commitment. */
export function snapshotHash(signedPassport) {
  return bytesToHex(sha256(enc.encode(signedPassport.body))).slice(0, 32)
}

/** Token/USD price as committed in the memo: 8 significant digits, never exponent notation. */
export function fmtRate(price) {
  const s = String(Number(Number(price).toPrecision(8)))
  return s.includes('e') ? Number(price).toFixed(12).replace(/0+$/, '') : s
}

/** "redpocket:v1 usd=10.00 rate=<token/USD> snap=<hex> msg=<greeting>" */
export function giftMemo({ usd, rate, snap, msg }) {
  const clean = (msg ?? '').replace(/[^\x20-\x7E]/g, '').slice(0, 60)
  return `redpocket:v1 usd=${Number(usd).toFixed(2)} rate=${fmtRate(rate)} snap=${snap}${clean ? ` msg=${clean}` : ''}`
}
export function parseGiftMemo(text) {
  const m = /^redpocket:v1 usd=(\d+\.\d{2}) rate=([0-9.]+) snap=([0-9a-f]{32})(?: msg=(.*))?$/.exec(text ?? '')
  return m ? { usd: Number(m[1]), rateStr: m[2], rate: Number(m[2]), snap: m[3], msg: m[4] ?? '' } : null
}

/**
 * Build the gift transaction offline. The recent blockhash is the durable nonce value, and the first
 * instruction advances that nonce, so the transaction never expires but can execute at most once.
 */
export function buildGiftTx({ from, to, token, amountRaw, nonceAccount, nonceValue, memo }) {
  const fromPk = new PublicKey(from)
  const toPk = new PublicKey(to)
  const ixs = [
    SystemProgram.nonceAdvance({ noncePubkey: new PublicKey(nonceAccount), authorizedPubkey: fromPk }),
  ]
  if (token.devnetMint === 'native') {
    ixs.push(SystemProgram.transfer({ fromPubkey: fromPk, toPubkey: toPk, lamports: BigInt(amountRaw) }))
  } else {
    const mint = new PublicKey(token.devnetMint)
    const src = getAssociatedTokenAddressSync(mint, fromPk, true)
    const dst = getAssociatedTokenAddressSync(mint, toPk, true)
    ixs.push(
      createAssociatedTokenAccountIdempotentInstruction(fromPk, dst, toPk, mint),
      createTransferCheckedInstruction(src, mint, dst, fromPk, BigInt(amountRaw), token.decimals),
    )
  }
  ixs.push(new TransactionInstruction({ programId: MEMO_PROGRAM_ID, keys: [], data: Buffer.from(memo, 'utf8') }))
  const message = new TransactionMessage({ payerKey: fromPk, recentBlockhash: nonceValue, instructions: ixs }).compileToLegacyMessage()
  return new VersionedTransaction(message)
}

function readU64LE(bytes, off) {
  let v = 0n
  for (let i = 7; i >= 0; i--) v = (v << 8n) | BigInt(bytes[off + i])
  return v
}

/** Decode and verify a signed gift transaction without any network access. */
export function inspectGiftTx(signedTxB64) {
  const tx = VersionedTransaction.deserialize(fromB64(signedTxB64))
  const msg = tx.message
  const keys = msg.staticAccountKeys.map((k) => k.toBase58())
  const msgBytes = msg.serialize()
  const payer = keys[0]
  const errors = []
  for (let i = 0; i < msg.header.numRequiredSignatures; i++) {
    if (!ed25519.verify(tx.signatures[i], msgBytes, bs58.decode(keys[i]))) errors.push(`missing or invalid signature for ${keys[i]}`)
  }
  const ixs = msg.compiledInstructions.map((ix) => ({
    program: keys[ix.programIdIndex],
    accounts: ix.accountKeyIndexes.map((i) => keys[i]),
    data: ix.data,
  }))
  const first = ixs[0]
  let nonceAccount = null
  // SystemInstruction::AdvanceNonceAccount = 4 (u32 LE)
  if (first && first.program === SYSTEM_PROGRAM && first.data.length === 4 && first.data[0] === 4) nonceAccount = first.accounts[0]
  else errors.push('first instruction is not a durable nonce advance')

  let transfer = null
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
export function paysOwner(transfer, owner) {
  if (!transfer) return false
  if (transfer.kind === 'sol') return transfer.destination === owner
  const ataAddr = getAssociatedTokenAddressSync(new PublicKey(transfer.mint), new PublicKey(owner), true).toBase58()
  return transfer.destination === ataAddr
}

/**
 * Relay packet = the money and the price that priced it, travelling together:
 * { v, id, signedTx, priceSnapshot, hopPath[], ttl, createdAt, latestQuote?, meta }
 */
export function makePacket({ signedTx, priceSnapshot, from, to, symbol }) {
  const info = inspectGiftTx(signedTx)
  return {
    v: 1,
    id: info.signature,
    signedTx,
    priceSnapshot,
    hopPath: [],
    ttl: DEFAULT_TTL,
    createdAt: Math.floor(Date.now() / 1000),
    meta: { from, to, symbol },
  }
}

/**
 * What every hop runs before storing or forwarding a packet. Forged or mismatched packets are dropped.
 * Returns the decoded gift so the hop can show its USD value.
 */
export function verifyPacket(packet, nowSec = Math.floor(Date.now() / 1000), pinned = undefined) {
  const errors = []
  let gift = null
  try {
    gift = inspectGiftTx(packet.signedTx)
    errors.push(...gift.errors)
    if (gift.signature !== packet.id) errors.push('packet id does not match the transaction signature')
  } catch (e) {
    errors.push(`undecodable transaction: ${e?.message ?? e}`)
  }
  const snap = verifyPassport(packet.priceSnapshot, pinned)
  if (!snap.ok) errors.push(`price snapshot: ${snap.error}`)
  if (snap.ok && gift?.memo) {
    if (snapshotHash(packet.priceSnapshot) !== gift.memo.snap) errors.push('price snapshot does not match the on-chain memo commitment')
    const entry = snap.passport.tokens.find((t) => t.devnetMint === gift.transfer?.mint)
    if (!entry) errors.push('snapshot does not price the gifted token')
    else if (fmtRate(entry.priceUsd) !== gift.memo.rateStr) errors.push('memo rate does not match the snapshot')
  }
  let latest = null
  if (packet.latestQuote) {
    const l = verifyPassport(packet.latestQuote, pinned)
    if (l.ok) latest = l.passport
    else errors.push(`latest quote: ${l.error}`) // a bad latestQuote is dropped by the caller, not fatal
  }
  if (!(packet.ttl >= 0)) errors.push('ttl exhausted')
  if (nowSec - (packet.createdAt ?? 0) > MAX_PACKET_AGE_SEC) errors.push('packet too old')
  const fatal = errors.filter((e) => !e.startsWith('latest quote'))
  return { ok: fatal.length === 0, errors, gift, snapshot: snap.ok ? snap.passport : null, latest }
}

/** USD value of a gift from a passport, using the token entry for its devnet mint. */
export function giftValue(gift, passport) {
  if (!gift?.transfer || !passport) return null
  const entry = passport.tokens.find((t) => t.devnetMint === gift.transfer.mint)
  if (!entry || !(entry.priceUsd > 0)) return null
  const amount = Number(gift.transfer.amountRaw) / 10 ** entry.decimals
  return { symbol: entry.symbol, amount, usd: amount * entry.priceUsd, fetchedAt: passport.fetchedAt, entry }
}

export { toB64, fromB64 }
