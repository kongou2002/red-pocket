// Red Pocket proxy: CoinGecko (key stays here) -> signed price passports, plus devnet setup sponsorship.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { PublicKey } from '@solana/web3.js'
import { callLog } from './coingecko.mjs'
import { DATA_DIR, GIFT_TOKENS, PORT, SETUP } from './config.mjs'
import { getPassport } from './passport.mjs'
import { buildSetupTx, connection, createNonceAccounts, mintMirrors, venue } from './solana.mjs'

fs.mkdirSync(DATA_DIR, { recursive: true })
const setupLog = path.join(DATA_DIR, 'setups.jsonl')
const lastSetup = new Map()

function send(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json',
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type',
  })
  res.end(JSON.stringify(body))
}

async function readJson(req) {
  let raw = ''
  for await (const chunk of req) {
    raw += chunk
    if (raw.length > 64_000) throw new Error('body too large')
  }
  return raw ? JSON.parse(raw) : {}
}

const routes = {
  'GET /api/health': async () => ({
    ok: true,
    venue: venue().publicKey.toBase58(),
    venueSol: (await connection.getBalance(venue().publicKey)) / 1e9,
    coingeckoCalls: callLog.slice(0, 10),
  }),

  'GET /api/passport': async () => getPassport(),

  // Offline readiness for a giver: durable nonces (authority = wallet), a mirror-token grant,
  // and a setup transaction the wallet signs through MWA (test-USDC faucet + fee grant).
  'POST /api/setup': async (req) => {
    const { wallet, nonces } = await readJson(req)
    const owner = new PublicKey(wallet) // throws on a bad address
    const key = owner.toBase58()
    const now = Date.now() / 1000
    if (now - (lastSetup.get(key) ?? 0) < SETUP.cooldownSec) {
      throw Object.assign(new Error('Setup was just done for this wallet; try again in a minute'), { status: 429 })
    }
    lastSetup.set(key, now)
    const count = Math.min(Math.max(Number(nonces) || SETUP.nonceAccounts, 1), 5)
    const signed = await getPassport()
    const passport = JSON.parse(signed.body)
    const grants = passport.tokens
      .filter((t) => t.kind === 'spl' && t.priceUsd > 0)
      .map((t) => ({
        symbol: t.symbol,
        devnetMint: t.devnetMint,
        decimals: t.decimals,
        raw: BigInt(Math.floor((SETUP.mirrorGrantUsd / t.priceUsd) * 10 ** t.decimals)).toString(),
      }))
    const [n, mirrorSignature] = await Promise.all([createNonceAccounts(key, count), mintMirrors(key, grants)])
    const setup = await buildSetupTx(key, SETUP.gasLamports)
    const record = {
      at: new Date().toISOString(),
      wallet: key,
      nonceAccounts: n.accounts,
      nonceSignature: n.signature,
      mirrorSignature,
      grants: grants.map((g) => ({ symbol: g.symbol, raw: g.raw })),
    }
    fs.appendFileSync(setupLog, JSON.stringify(record) + '\n')
    return {
      ...record,
      setupTx: setup.base64,
      lastValidBlockHeight: setup.lastValidBlockHeight,
      passport: signed,
    }
  },

  'GET /api/tokens': async () => ({ tokens: GIFT_TOKENS }),
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204, {})
  const route = routes[`${req.method} ${req.url.split('?')[0]}`]
  if (!route) return send(res, 404, { error: 'not found' })
  const started = Date.now()
  try {
    const body = await route(req)
    send(res, 200, body)
  } catch (e) {
    send(res, e.status ?? 500, { error: e.message ?? String(e) })
  } finally {
    console.log(`${req.method} ${req.url.split('?')[0]} ${res.statusCode} ${Date.now() - started}ms`)
  }
})

server.listen(PORT, () => {
  console.log(`Red Pocket proxy on http://localhost:${PORT} (venue ${venue().publicKey.toBase58()})`)
})
