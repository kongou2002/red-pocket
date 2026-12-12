// Builds and signs the "price passport": a CoinGecko snapshot phones can carry and verify offline.
import { ed25519 } from '@noble/curves/ed25519'
import { basePrices, deepestPool, onchainTokenPrices, poolWithComposition } from './coingecko.mjs'
import { FIATS, GIFT_TOKENS, PASSPORT_KEYPAIR, PASSPORT_PUBKEY } from './config.mjs'
import { loadKeypair } from './solana.mjs'

let signer
function passportKey() {
  if (!signer) {
    signer = loadKeypair(PASSPORT_KEYPAIR)
    if (signer.publicKey.toBase58() !== PASSPORT_PUBKEY) {
      throw new Error('Passport key does not match PASSPORT_PUBKEY pinned in shared/tokens.js')
    }
  }
  return signer
}

const n = (v) => (v == null ? null : Number(v))

async function splEntry(token, onchainPrice) {
  const { pool, poolCount } = await deepestPool(token.mainnetMint)
  const base = {
    symbol: token.symbol,
    name: token.name,
    kind: 'spl',
    mainnetMint: token.mainnetMint,
    devnetMint: token.devnetMint,
    decimals: token.decimals,
    priceUsd: onchainPrice,
    poolsSeen: poolCount,
  }
  if (!pool) return { ...base, poolAddress: null, exitSideLiquidityUsd: 0, giftSideBalance: 0 }
  const d = await poolWithComposition(pool.attributes.address)
  const a = d.attributes
  const isBase = d.relationships.base_token.data.id === `solana_${token.mainnetMint}`
  const gift = isBase ? 'base' : 'quote'
  const exit = isBase ? 'quote' : 'base'
  return {
    ...base,
    priceUsd: onchainPrice ?? n(a[`${gift}_token_price_usd`]),
    poolPriceUsd: n(a[`${gift}_token_price_usd`]),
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
  const spl = GIFT_TOKENS.filter((t) => t.kind === 'spl')
  const [{ data: simple, path: simplePath }, { prices, path: onchainPath }] = await Promise.all([
    basePrices(FIATS),
    onchainTokenPrices(spl.map((t) => t.mainnetMint)),
  ])
  const usdc = simple['usd-coin']
  const fx = {}
  for (const c of FIATS) fx[c] = usdc[c] / usdc.usd // units of fiat per 1 USD, via USDC
  const tokens = []
  for (const t of GIFT_TOKENS) {
    if (t.kind === 'base') {
      const s = simple[t.coingeckoId]
      tokens.push({
        symbol: t.symbol,
        name: t.name,
        kind: 'base',
        devnetMint: t.devnetMint,
        decimals: t.decimals,
        coingeckoId: t.coingeckoId,
        priceUsd: s.usd,
        fiat: Object.fromEntries(FIATS.map((c) => [c, s[c]])),
        lastUpdatedAt: s.last_updated_at,
      })
    }
  }
  const splEntries = await Promise.all(spl.map((t) => splEntry(t, n(prices[t.mainnetMint]))))
  tokens.push(...splEntries)
  const fetchedAt = Math.floor(Date.now() / 1000)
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
  const bodyStr = JSON.stringify(body)
  const sig = ed25519.sign(new TextEncoder().encode(bodyStr), passportKey().secretKey.slice(0, 32))
  const signed = { body: bodyStr, sig: Buffer.from(sig).toString('base64'), signer: PASSPORT_PUBKEY }
  latest = { fetchedAt, signed }
  return signed
}
