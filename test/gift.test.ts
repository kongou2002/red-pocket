// Offline protocol tests: no network. A throwaway passport key stands in for the backend key.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ed25519 } from '@noble/curves/ed25519'
import { Keypair } from '@solana/web3.js'
import bs58 from 'bs58'
import {
  buildGiftTx,
  fmtRate,
  giftMemo,
  giftValue,
  inspectGiftTx,
  makePacket,
  parseGiftMemo,
  paysOwner,
  snapshotHash,
  verifyPacket,
} from '../shared/gift'
import { verifyPassport, type Passport, type Signed, type TokenEntry } from '../shared/passport'
import { giftability, maxSellable } from '../shared/policy'
import { tokenBySymbol } from '../shared/tokens'

const passportKey = ed25519.utils.randomPrivateKey()
const passportPub = bs58.encode(ed25519.getPublicKey(passportKey))
function signPassport(body: object): Signed {
  const s = JSON.stringify(body)
  return { body: s, sig: Buffer.from(ed25519.sign(new TextEncoder().encode(s), passportKey)).toString('base64'), signer: passportPub }
}
const USDC = tokenBySymbol('USDC')! // a token-program gift (test USDC)
const entry = {
  symbol: 'USDC',
  devnetMint: USDC.devnetMint,
  decimals: 6,
  priceUsd: 0.008,
  exitSideLiquidityUsd: 230000,
  giftSideBalance: 26_000_000,
} as TokenEntry
const body = { v: 1, fetchedAt: Math.floor(Date.now() / 1000), fx: { usd: 1 }, tokens: [entry] } as unknown as Passport
const passport = signPassport(body)

test('passport verifies only with the pinned key and untampered body', () => {
  assert.equal(verifyPassport(passport, passportPub).ok, true)
  assert.equal(verifyPassport(passport).ok, false) // not the real pinned backend key
  assert.equal(verifyPassport({ ...passport, body: passport.body.replace('0.008', '0.009') }, passportPub).ok, false)
})

test('policy caps envelope size by exit depth and blocks thin pools', () => {
  const g = giftability(entry, 60)
  assert.equal(g.giftable, true)
  assert.ok(Math.abs(g.capTokens - Math.min(maxSellable(26_000_000), (230000 * 0.02) / 0.008)) < 1e-6)
  assert.equal(giftability({ ...entry, exitSideLiquidityUsd: 4687 }, 60).giftable, false)
  assert.equal(giftability(entry, 7 * 3600).giftable, false) // stale passport
})

function signedGift({ amountRaw = 25_000_000n, memoOverride }: { amountRaw?: bigint; memoOverride?: string } = {}) {
  const giver = Keypair.generate()
  const receiver = Keypair.generate()
  const nonce = Keypair.generate()
  const memo = memoOverride ?? giftMemo({ usd: 0.2, rate: 0.008, snap: snapshotHash(passport), msg: 'Happy New Year' })
  const tx = buildGiftTx({
    from: giver.publicKey.toBase58(),
    to: receiver.publicKey.toBase58(),
    mint: USDC.devnetMint,
    decimals: USDC.decimals,
    amountRaw,
    nonceAccount: nonce.publicKey.toBase58(),
    nonceValue: Keypair.generate().publicKey.toBase58(),
    memo,
  })
  tx.sign([giver])
  return { giver, receiver, nonce, b64: Buffer.from(tx.serialize()).toString('base64') }
}

test('gift tx decodes offline: nonce advance first, transfer to receiver ATA, memo commitment', () => {
  const { receiver, nonce, b64, giver } = signedGift()
  const info = inspectGiftTx(b64)
  assert.equal(info.ok, true, info.errors.join())
  assert.equal(info.payer, giver.publicKey.toBase58())
  assert.equal(info.nonceAccount, nonce.publicKey.toBase58())
  assert.equal(info.transfer?.amountRaw, 25_000_000n)
  assert.equal(paysOwner(info.transfer, receiver.publicKey.toBase58()), true)
  assert.equal(paysOwner(info.transfer, Keypair.generate().publicKey.toBase58()), false)
  assert.equal(info.memo?.usd, 0.2)
  assert.equal(info.memo?.rateStr, '0.008')
  assert.equal(info.memo?.snap, snapshotHash(passport))
})

test('a relay cannot alter the signed transaction', () => {
  const { b64 } = signedGift()
  const bytes = Buffer.from(b64, 'base64')
  bytes[bytes.length - 20] ^= 0xff // flip a byte inside the memo
  assert.equal(inspectGiftTx(bytes.toString('base64')).ok, false)
})

test('packet verification: snapshot must come from the pinned key and match the memo hash', () => {
  const { b64 } = signedGift()
  const p = makePacket({ signedTx: b64, priceSnapshot: passport, from: {}, to: {}, symbol: 'USDC' })
  const v = verifyPacket(p)
  assert.ok(v.errors.some((e) => e.includes('unknown key'))) // the app rejects snapshots not signed by the backend
  const other = signPassport({ ...body, fetchedAt: body.fetchedAt + 1 })
  assert.notEqual(snapshotHash(other), snapshotHash(passport)) // a swapped snapshot breaks the commitment
  const value = giftValue(v.gift, body)
  assert.ok(Math.abs(value!.usd - 25 * 0.008) < 1e-9)
})

test('every hop accepts a genuine packet and drops forged ones', () => {
  const { b64 } = signedGift()
  const now = Math.floor(Date.now() / 1000)
  const p = makePacket({ signedTx: b64, priceSnapshot: passport, from: {}, to: {}, symbol: 'USDC' })
  assert.equal(verifyPacket(p, now, passportPub).ok, true)
  const swapped = { ...p, priceSnapshot: signPassport({ ...body, tokens: [{ ...entry, priceUsd: 0.02 }] }) }
  assert.equal(verifyPacket(swapped, now, passportPub).ok, false) // validly signed but not the committed one
  assert.equal(verifyPacket({ ...p, id: 'x' }, now, passportPub).ok, false)
  assert.equal(verifyPacket({ ...p, ttl: -1 }, now, passportPub).ok, false) // TTL exhausted
  assert.equal(verifyPacket({ ...p, createdAt: now - 73 * 3600 }, now, passportPub).ok, false) // too old
  const fresher = signPassport({ ...body, fetchedAt: body.fetchedAt + 600 })
  const v = verifyPacket({ ...p, latestQuote: fresher }, now, passportPub)
  assert.equal(v.ok, true)
  assert.equal(v.latest?.fetchedAt, body.fetchedAt + 600) // latestQuote refreshes without touching signedTx
})

test('memo rate formatting never uses exponent notation', () => {
  assert.equal(fmtRate(0.0000018834066782450002), '0.0000018834067')
  assert.equal(fmtRate(57.51), '57.51')
  const m = parseGiftMemo(giftMemo({ usd: 10, rate: 0.0000018834066782450002, snap: 'a'.repeat(32), msg: 'hi' }))
  assert.equal(m?.usd, 10)
  assert.equal(m?.rateStr, '0.0000018834067')
})

test('SOL gift: system transfer after the nonce advance, paid to the receiver', () => {
  const SOL = tokenBySymbol('SOL')!
  const giver = Keypair.generate()
  const receiver = Keypair.generate()
  const tx = buildGiftTx({
    from: giver.publicKey.toBase58(),
    to: receiver.publicKey.toBase58(),
    mint: 'native',
    decimals: 9,
    amountRaw: 173_000_000n,
    nonceAccount: Keypair.generate().publicKey.toBase58(),
    nonceValue: Keypair.generate().publicKey.toBase58(),
    memo: giftMemo({ usd: 10, rate: 57.51, snap: 'b'.repeat(32) }),
  })
  tx.sign([giver])
  const info = inspectGiftTx(Buffer.from(tx.serialize()).toString('base64'))
  assert.equal(info.ok, true, info.errors.join())
  assert.equal(info.transfer?.kind, 'sol')
  assert.equal(info.transfer?.amountRaw, 173_000_000n)
  assert.equal(paysOwner(info.transfer, receiver.publicKey.toBase58()), true)
  assert.equal(info.memo?.usd, 10)
})

test('mainnet USDC gift: real USDC mint is priced by the same snapshot entry', () => {
  const mainnetBody = { ...body, tokens: [{ ...entry, mainnetMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' }] } as unknown as Passport
  const snap = signPassport(mainnetBody)
  const giver = Keypair.generate()
  const receiver = Keypair.generate()
  const tx = buildGiftTx({
    from: giver.publicKey.toBase58(),
    to: receiver.publicKey.toBase58(),
    mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    decimals: 6,
    amountRaw: 25_000_000n,
    nonceAccount: Keypair.generate().publicKey.toBase58(),
    nonceValue: Keypair.generate().publicKey.toBase58(),
    memo: giftMemo({ usd: 0.2, rate: 0.008, snap: snapshotHash(snap) }),
  })
  tx.sign([giver])
  const p = makePacket({ signedTx: Buffer.from(tx.serialize()).toString('base64'), priceSnapshot: snap, cluster: 'mainnet-beta' })
  assert.equal(p.cluster, 'mainnet-beta')
  const v = verifyPacket(p, Math.floor(Date.now() / 1000), passportPub)
  assert.equal(v.ok, true, v.errors.join())
  assert.equal(v.gift?.transfer?.mint, 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v')
  assert.equal(paysOwner(v.gift?.transfer, receiver.publicKey.toBase58()), true)
})

test('security #4: a memo USD label that does not match amount x rate is fatal', () => {
  const now = Math.floor(Date.now() / 1000)
  const lie = giftMemo({ usd: 100, rate: 0.008, snap: snapshotHash(passport), msg: 'trust me' })
  const p = makePacket({ signedTx: signedGift({ memoOverride: lie }).b64, priceSnapshot: passport, from: {}, to: {}, symbol: 'USDC' })
  const v = verifyPacket(p, now, passportPub)
  assert.equal(v.ok, false)
  assert.ok(v.errors.some((e) => e.includes('memo says $100.00')))
  // within max($0.01, 1%) passes: $0.20 actual, $0.21 label
  const close = giftMemo({ usd: 0.21, rate: 0.008, snap: snapshotHash(passport) })
  const ok = makePacket({ signedTx: signedGift({ memoOverride: close }).b64, priceSnapshot: passport, from: {}, to: {}, symbol: 'USDC' })
  assert.equal(verifyPacket(ok, now, passportPub).ok, true)
})

test('security #8: an envelope over the offline cap is flagged on the receive side', () => {
  const now = Math.floor(Date.now() / 1000)
  // 7,500 units at $0.008 = $60 > $50 cap
  const memo = giftMemo({ usd: 60, rate: 0.008, snap: snapshotHash(passport) })
  const p = makePacket({ signedTx: signedGift({ amountRaw: 7_500_000_000n, memoOverride: memo }).b64, priceSnapshot: passport, from: {}, to: {}, symbol: 'USDC' })
  const v = verifyPacket(p, now, passportPub)
  assert.equal(v.ok, true, v.errors.join())
  assert.ok(v.flags.some((f) => f.includes('offline limit')))
})

test('security #9: stale snapshot and future createdAt are flagged', () => {
  const now = Math.floor(Date.now() / 1000)
  const { b64 } = signedGift()
  const p = makePacket({ signedTx: b64, priceSnapshot: passport, from: {}, to: {}, symbol: 'USDC' })
  assert.deepEqual(verifyPacket(p, now, passportPub).flags, [])
  const late = { ...p, createdAt: body.fetchedAt + 7 * 3600 }
  assert.ok(verifyPacket(late, late.createdAt, passportPub).flags.some((f) => f.includes('6 h old')))
  const future = { ...p, createdAt: now + 3600 }
  assert.ok(verifyPacket(future, now, passportPub).flags.some((f) => f.includes('future')))
})
