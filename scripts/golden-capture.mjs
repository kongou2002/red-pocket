// Parity fixtures for the Go port. `record` saves real CoinGecko responses; `replay` runs the JS passport
// builder on them with a fixed clock and a fixed TEST key, writing the golden signed passport.
import fs from 'node:fs'
import path from 'node:path'
import { Keypair } from '@solana/web3.js'

const mode = process.argv[2]
const dir = 'backend/testdata/coingecko'
const keyOf = (url) => url.replace('https://pro-api.coingecko.com/api/v3', '').replace(/[^A-Za-z0-9]+/g, '_').slice(0, 180) + '.json'
const realFetch = globalThis.fetch

// Fixed TEST key (seed = 32 bytes 0x01..0x20). Never used outside tests.
const seed = Uint8Array.from({ length: 32 }, (_, i) => i + 1)
const testKey = Keypair.fromSeed(seed)
const keyFile = path.join(process.env.TMPDIR ?? '/tmp', 'rp-test-passport-key.json')
fs.writeFileSync(keyFile, JSON.stringify(Array.from(testKey.secretKey)))
process.env.PASSPORT_KEYPAIR = keyFile
process.env.PASSPORT_SKIP_PIN = '1'

if (mode === 'record') {
  globalThis.fetch = async (url, init) => {
    const res = await realFetch(url, init)
    const text = await res.text()
    fs.writeFileSync(path.join(dir, keyOf(String(url))), text)
    return new Response(text, { status: res.status, headers: { 'content-type': 'application/json' } })
  }
} else {
  process.env.COINGECKO_PRO_API_KEY = 'replay'
  globalThis.fetch = async (url) => new Response(fs.readFileSync(path.join(dir, keyOf(String(url))), 'utf8'), { status: 200 })
  Date.now = () => 1797105600000
}
const { getPassport } = await import('../server/passport.mjs')
const signed = await getPassport()
if (mode !== 'record') {
  fs.writeFileSync('backend/testdata/passport_golden.json', JSON.stringify({ fetchedAt: 1797105600, testSeedHex: Buffer.from(seed).toString('hex'), signer: testKey.publicKey.toBase58(), ...signed }, null, 2))
  console.log('golden written; signer', testKey.publicKey.toBase58(), 'body bytes', signed.body.length)
} else console.log('recorded', fs.readdirSync(dir).length, 'responses')
fs.unlinkSync(keyFile)
