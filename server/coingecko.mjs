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

/** SOL and USDC in every passport fiat, from /simple/price. */
export async function basePrices(fiats) {
  const vs = fiats.join(',')
  const path = `/simple/price?ids=solana,usd-coin&vs_currencies=${vs}&include_last_updated_at=true`
  return { data: await cg(path, 60), path: path.split('&include')[0] }
}

/** USD prices for mainnet mints, from the onchain simple token price endpoint. */
export async function onchainTokenPrices(mints) {
  const path = `/onchain/simple/networks/solana/token_price/${mints.join(',')}`
  const d = await cg(path, 60)
  return { prices: d.data?.attributes?.token_prices ?? {}, path: '/onchain/simple/networks/solana/token_price/{mints}' }
}

// Exit assets: a gift only counts as sellable into one of these (mainnet mints).
export const EXIT_ASSETS = {
  So11111111111111111111111111111111111111112: 'SOL',
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'USDC',
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'USDT',
}

/**
 * Deepest pool for a mainnet Solana token whose other side is a major exit asset (SOL/USDC/USDT).
 * Without this filter, spoofed pools ("MONERO / SOL" reporting a $1.8B reserve) win a plain reserve sort.
 */
export async function deepestPool(mainnetMint) {
  const d = await cg(`/onchain/networks/solana/tokens/${mainnetMint}/pools?page=1`, 120)
  const all = d.data ?? []
  const pools = all.filter((p) => {
    const b = p.relationships.base_token.data.id.slice(7)
    const q = p.relationships.quote_token.data.id.slice(7)
    const other = b === mainnetMint ? q : q === mainnetMint ? b : null
    return other && other !== mainnetMint && EXIT_ASSETS[other] && Number(p.attributes.reserve_in_usd) > 0 && Number(p.attributes.volume_usd?.h24) > 0
  })
  pools.sort((a, b) => Number(b.attributes.reserve_in_usd) - Number(a.attributes.reserve_in_usd))
  return { pool: pools[0] ?? null, poolCount: all.length, eligible: pools.length }
}

/** Pool detail with per-side composition (token balances and per-side liquidity in USD). */
export async function poolWithComposition(poolAddress) {
  const d = await cg(`/onchain/networks/solana/pools/${poolAddress}?include_composition=true`, 60)
  return d.data
}
