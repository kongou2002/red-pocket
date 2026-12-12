// Server-side CoinGecko Pro client. The API key never leaves this process.
import './config.mjs'

const BASE = 'https://pro-api.coingecko.com/api/v3'
const cache = new Map() // path -> { at, ttl, data }
export const callLog = [] // last calls, for the /api/health debug view (paths only, never the key)

export async function cg(pathAndQuery, ttlSec = 60) {
  const hit = cache.get(pathAndQuery)
  const now = Date.now()
  if (hit && now - hit.at < hit.ttl * 1000) return { ...hit.data, _cache: 'hit' }
  const key = process.env.COINGECKO_PRO_API_KEY
  if (!key) throw new Error('COINGECKO_PRO_API_KEY is not set (copy .env.example to .env)')
  const res = await fetch(BASE + pathAndQuery, { headers: { 'x-cg-pro-api-key': key, accept: 'application/json' } })
  callLog.unshift({ at: new Date().toISOString(), path: pathAndQuery.split('?')[0], status: res.status })
  callLog.length = Math.min(callLog.length, 30)
  if (!res.ok) {
    const body = await res.text()
    throw new Error(`CoinGecko ${res.status} on ${pathAndQuery.split('?')[0]}: ${body.slice(0, 160)}`)
  }
  const data = await res.json()
  cache.set(pathAndQuery, { at: now, ttl: ttlSec, data })
  return data
}

/** USDC price in VND and USD from /simple/price; VND-per-USD is derived from it. */
export async function usdcVnd() {
  const d = await cg('/simple/price?ids=usd-coin&vs_currencies=vnd,usd&include_last_updated_at=true', 60)
  const u = d['usd-coin']
  return {
    usdcVnd: u.vnd,
    usdcUsd: u.usd,
    vndPerUsd: u.vnd / u.usd,
    lastUpdatedAt: u.last_updated_at,
    endpoint: '/simple/price?ids=usd-coin&vs_currencies=vnd,usd',
  }
}

/** Deepest pool for a mainnet Solana token, from the token's top pools. */
export async function deepestPool(mainnetMint) {
  const d = await cg(`/onchain/networks/solana/tokens/${mainnetMint}/pools?page=1`, 120)
  const pools = (d.data ?? []).filter((p) => Number(p.attributes.reserve_in_usd) > 0)
  pools.sort((a, b) => Number(b.attributes.reserve_in_usd) - Number(a.attributes.reserve_in_usd))
  return { pool: pools[0] ?? null, poolCount: d.data?.length ?? 0 }
}

/** Pool detail with per-side composition (token balances and per-side liquidity in USD). */
export async function poolWithComposition(poolAddress) {
  const d = await cg(`/onchain/networks/solana/pools/${poolAddress}?include_composition=true`, 60)
  return d.data
}
