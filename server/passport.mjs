// Builds and signs the "price passport": a USD CoinGecko snapshot phones carry and verify offline.
import { ed25519 } from '@noble/curves/ed25519'
import { basePrices, deepestPool, onchainTokenPrices, poolWithComposition } from './coingecko.mjs'
import { GIFT_TOKENS, PASSPORT_KEYPAIR, PASSPORT_PUBKEY } from './config.mjs'
import { loadKeypair } from './solana.mjs'

let signer
function passportKey() {
  if (!signer) {
    signer = loadKeypair(PASSPORT_KEYPAIR)
    if (signer.publicKey.toBase58() !== PASSPORT_PUBKEY && process.env.PASSPORT_SKIP_PIN !== '1') {
      throw new Error('Passport key does not match PASSPORT_PUBKEY pinned in shared/tokens.js')
    }
  }
  return signer
}

const n = (v) => (v == null ? null : Number(v))

async function tokenEntry(token, simple, onchain) {
  const s = simple[token.coingeckoId]
  const base = {
    symbol: token.symbol,
    name: token.name,
    coingeckoId: token.coingeckoId,
    mainnetMint: token.mainnetMint,
    devnetMint: token.devnetMint,
    decimals: token.decimals,
    priceUsd: s.usd, // what sets the gift amount at signing
    lastUpdatedAt: s.last_updated_at,
    onchainPriceUsd: n(onchain[token.mainnetMint]), // cross-check from onchain DEX data
  }
  const { pool, poolCount } = await deepestPool(token.mainnetMint)
  if (!pool) return { ...base, poolAddress: null, exitSideLiquidityUsd: 0, giftSideBalance: 0, poolsSeen: poolCount }
  const d = await poolWithComposition(pool.attributes.address)
  const a = d.attributes
  const isBase = d.relationships.base_token.data.id === `solana_${token.mainnetMint}`
  const gift = isBase ? 'base' : 'quote'
  const exit = isBase ? 'quote' : 'base'
  return {
    ...base,
    poolsSeen: poolCount,
    poolAddress: a.address,
    poolName: a.name,
    dex: d.relationships.dex?.data?.id ?? null,
    reserveUsd: n(a.reserve_in_usd),
    giftSideBalance: n(a[`${gift}_token_balance`]),
    giftSideLiquidityUsd: n(a[`${gift}_token_liquidity_usd`]),
    exitSideBalance: n(a[`${exit}_token_balance`]),
    exitSideLiquidityUsd: n(a[`${exit}_token_liquidity_usd`]),
    exitSymbol: a.name.split(' / ')[isBase ? 1 : 0] ?? exit,
    volume24hUsd: n(a.volume_usd?.h24),
    sells24h: a.transactions?.h24?.sells ?? null,
    buys24h: a.transactions?.h24?.buys ?? null,
    priceChange24h: n(a.price_change_percentage?.h24),
  }
}

let latest = null
/** Returns a signed passport, rebuilt at most once a minute. */
export async function getPassport() {
  if (latest && Date.now() / 1000 - latest.fetchedAt < 60) return latest.signed
  const [{ data: simple, path: simplePath }, { prices: onchain, path: onchainPath }] = await Promise.all([
    basePrices(['usd']),
    onchainTokenPrices(GIFT_TOKENS.map((t) => t.mainnetMint)),
  ])
  const tokens = await Promise.all(GIFT_TOKENS.map((t) => tokenEntry(t, simple, onchain)))
  const fetchedAt = Math.floor(Date.now() / 1000)
  const fx = { usd: 1 }
  const body = {
    v: 1,
    issuer: 'red-pocket-proxy',
    source: 'Data by CoinGecko API',
    network: 'solana',
    fetchedAt,
    fx,
    tokens,
    endpoints: [
      simplePath,
      onchainPath,
      '/onchain/networks/solana/tokens/{mint}/pools',
      '/onchain/networks/solana/pools/{pool}?include_composition=true',
    ],
  }
  const signed = signBody(body)
  // Compact per-token snapshots: what a gift packet carries (one token), well under 1 KB.
  signed.minis = Object.fromEntries(
    tokens.map((t) => [t.symbol, signBody({ v: 1, kind: 'mini', issuer: body.issuer, source: body.source, fetchedAt, fx, tokens: [t] })]),
  )
  latest = { fetchedAt, signed }
  return signed
}

function signBody(body) {
  const bodyStr = JSON.stringify(body)
  const sig = ed25519.sign(new TextEncoder().encode(bodyStr), passportKey().secretKey.slice(0, 32))
  return { body: bodyStr, sig: Buffer.from(sig).toString('base64'), signer: process.env.PASSPORT_SKIP_PIN === '1' ? passportKey().publicKey.toBase58() : PASSPORT_PUBKEY }
}
