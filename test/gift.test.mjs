// Offline protocol tests: no network. A throwaway passport key stands in for the proxy key.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ed25519 } from '@noble/curves/ed25519'
import { Keypair } from '@solana/web3.js'
import bs58 from 'bs58'
import { buildGiftTx, giftMemo, inspectGiftTx, makePacket, paysOwner, snapshotHash, verifyPacket, giftValue } from '../shared/gift.js'
import { verifyPassport } from '../shared/passport.js'
import { giftability, maxSellable } from '../shared/policy.js'
import * as tokens from '../shared/tokens.js'

const passportKey = ed25519.utils.randomPrivateKey()
const passportPub = bs58.encode(ed25519.getPublicKey(passportKey))
function signPassport(body) {
  const s = JSON.stringify(body)
  return { body: s, sig: Buffer.from(ed25519.sign(new TextEncoder().encode(s), passportKey)).toString('base64'), signer: passportPub }
}
const SKR = tokens.tokenBySymbol('SKR')
const body = {
  v: 1, fetchedAt: Math.floor(Date.now() / 1000), fx: { usd: 1, vnd: 26086, krw: 1325 },
  tokens: [{ symbol: 'SKR', kind: 'spl', devnetMint: SKR.devnetMint, decimals: 6, priceUsd: 0.008, exitSideLiquidityUsd: 230000, giftSideBalance: 26_000_000 }],
}
const passport = signPassport(body)

// verifyPacket checks against the pinned key; for tests we re-point the pin through verifyPassport's param.
test('passport verifies only with the pinned key and untampered body', () => {
  assert.equal(verifyPassport(passport, passportPub).ok, true)
  assert.equal(verifyPassport(passport).ok, false) // not the real pinned proxy key
  assert.equal(verifyPassport({ ...passport, body: passport.body.replace('26086', '99999') }, passportPub).ok, false)
})

test('policy caps envelope size by exit depth and blocks thin pools', () => {
  const g = giftability(body.tokens[0], 60)
  assert.equal(g.giftable, true)
  assert.ok(Math.abs(g.capTokens - Math.min(maxSellable(26_000_000), (230000 * 0.02) / 0.008)) < 1e-6)
  assert.equal(giftability({ ...body.tokens[0], exitSideLiquidityUsd: 4687 }, 60).giftable, false)
  assert.equal(giftability(body.tokens[0], 7 * 3600).giftable, false) // stale passport
})

function signedGift({ amountRaw = 25_000_000n, memoOverride } = {}) {
  const giver = Keypair.generate()
  const receiver = Keypair.generate()
  const nonce = Keypair.generate()
  const memo = memoOverride ?? giftMemo({ vnd: 200000, usdcVnd: 26086, snap: snapshotHash(passport), msg: 'Happy New Year' })
  const tx = buildGiftTx({
    from: giver.publicKey.toBase58(), to: receiver.publicKey.toBase58(), token: SKR, amountRaw,
    nonceAccount: nonce.publicKey.toBase58(), nonceValue: Keypair.generate().publicKey.toBase58(), memo,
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
  assert.equal(info.transfer.amountRaw, 25_000_000n)
  assert.equal(paysOwner(info.transfer, receiver.publicKey.toBase58()), true)
  assert.equal(paysOwner(info.transfer, Keypair.generate().publicKey.toBase58()), false)
  assert.equal(info.memo.vnd, 200000)
  assert.equal(info.memo.snap, snapshotHash(passport))
})

test('a relay cannot alter the signed transaction', () => {
  const { b64 } = signedGift()
  const bytes = Buffer.from(b64, 'base64')
  bytes[bytes.length - 20] ^= 0xff // flip a byte inside the memo
  assert.equal(inspectGiftTx(bytes.toString('base64')).ok, false)
})

test('packet verification: snapshot must match the memo hash', async () => {
  const { b64 } = signedGift()
  // Use the module with the test key pinned by monkey-patching the pin via tokens export is not possible
  // (ESM constants), so check the hash rule directly and the signature failure path.
  const p = makePacket({ signedTx: b64, priceSnapshot: passport, from: {}, to: {}, symbol: 'SKR' })
  const v = verifyPacket(p)
  assert.ok(v.errors.some((e) => e.includes('unknown key'))) // real app rejects non-proxy snapshots
  const other = signPassport({ ...body, fetchedAt: body.fetchedAt + 1 })
  assert.notEqual(snapshotHash(other), snapshotHash(passport)) // a swapped snapshot breaks the commitment
  const value = giftValue(v.gift, body)
  assert.equal(Math.round(value.fiat.vnd), Math.round(25 * 0.008 * 26086))
})

test('every hop accepts a genuine packet and drops forged ones', () => {
  const { b64 } = signedGift()
  const now = Math.floor(Date.now() / 1000)
  const p = makePacket({ signedTx: b64, priceSnapshot: passport, from: {}, to: {}, symbol: 'SKR' })
  assert.equal(verifyPacket(p, now, passportPub).ok, true)
  const swapped = { ...p, priceSnapshot: signPassport({ ...body, fx: { ...body.fx, vnd: 40000 } }) }
  assert.equal(verifyPacket(swapped, now, passportPub).ok, false) // validly signed but not the committed one
  assert.equal(verifyPacket({ ...p, id: 'x' }, now, passportPub).ok, false)
  const fresher = signPassport({ ...body, fetchedAt: body.fetchedAt + 600 })
  const withLatest = { ...p, latestQuote: fresher }
  const v = verifyPacket(withLatest, now, passportPub)
  assert.equal(v.ok, true)
  assert.equal(v.latest.fetchedAt, body.fetchedAt + 600) // latestQuote refreshes without touching signedTx
})
