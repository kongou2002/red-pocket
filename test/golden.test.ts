// Cross-language check: the app's TS verifier accepts what the Go signer produces (backend/testdata golden,
// which the Go test reproduces byte for byte), and rejects tampered or re-signed variants.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { snapshotHash } from '../shared/gift'
import { verifyPassport, type Signed } from '../shared/passport'
import { checkEnvelope } from '../shared/policy'

const golden = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'backend', 'testdata', 'passport_golden.json'), 'utf8')) as {
  fetchedAt: number
  signer: string
  body: string
  sig: string
  minis: Record<string, Signed>
}
const signed: Signed = { body: golden.body, sig: golden.sig, signer: golden.signer }

test('TS verifier accepts the golden passport and every mini under the test signer', () => {
  const v = verifyPassport(signed, golden.signer)
  assert.equal(v.ok, true, v.error)
  assert.equal(v.passport?.fetchedAt, golden.fetchedAt)
  assert.deepEqual(v.passport?.tokens.map((t) => t.symbol), ['SOL', 'USDC'])
  for (const [sym, mini] of Object.entries(golden.minis)) {
    const m = verifyPassport(mini, golden.signer)
    assert.equal(m.ok, true, `${sym}: ${m.error}`)
    assert.equal(m.passport?.tokens[0].symbol, sym)
    assert.match(snapshotHash(mini), /^[0-9a-f]{32}$/)
  }
})

test('golden token entries drive the offline policy (real CoinGecko pools)', () => {
  const v = verifyPassport(signed, golden.signer)
  assert.ok(v.ok)
  for (const t of v.passport!.tokens) {
    assert.ok(t.priceUsd > 0)
    assert.ok(['SOL', 'USDC', 'USDT'].includes(t.exitSymbol ?? ''), `${t.symbol} exits into ${t.exitSymbol}`)
    const c = checkEnvelope(10 / t.priceUsd, t, v.passport!, golden.fetchedAt + 60)
    assert.equal(c.ok, true, JSON.stringify(c.checks))
  }
})

test('negative control: tampered body, wrong pin and swapped mini are rejected', () => {
  assert.equal(verifyPassport({ ...signed, body: signed.body.replace('"v":1', '"v":2') }, golden.signer).ok, false)
  assert.equal(verifyPassport(signed).ok, false) // production pin is a different key
  const sol = golden.minis.SOL
  const usdc = golden.minis.USDC
  assert.equal(verifyPassport({ ...sol, sig: usdc.sig }, golden.signer).ok, false)
})
