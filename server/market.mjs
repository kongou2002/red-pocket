// Builds the live market view (value + exit check) for a gift from real CoinGecko responses.
import { deepestPool, poolWithComposition, usdcVnd } from './coingecko.mjs'
import { GIFT_TOKENS } from './config.mjs'
import { evaluatePolicy } from './policy.mjs'

export function tokenBySymbol(symbol) {
  return GIFT_TOKENS.find((t) => t.symbol === symbol)
}

/** Market view of one mainnet token: price and the deepest pool's per-side composition. */
export async function tokenMarket(token) {
  const { pool, poolCount } = await deepestPool(token.mainnetMint)
  if (!pool) return null
  const detail = await poolWithComposition(pool.attributes.address)
  const a = detail.attributes
  const baseId = detail.relationships.base_token.data.id
  const tokenIsBase = baseId === `solana_${token.mainnetMint}`
  const giftSide = tokenIsBase ? 'base' : 'quote'
  const exitSide = tokenIsBase ? 'quote' : 'base'
  const num = (v) => (v == null ? null : Number(v))
  return {
    symbol: token.symbol,
    mainnetMint: token.mainnetMint,
    priceUsd: num(a[`${giftSide}_token_price_usd`]),
    poolAddress: a.address,
    poolName: a.name,
    dex: detail.relationships.dex?.data?.id ?? null,
    poolsSeen: poolCount,
    reserveUsd: num(a.reserve_in_usd),
    giftSideBalance: num(a[`${giftSide}_token_balance`]),
    giftSideLiquidityUsd: num(a[`${giftSide}_token_liquidity_usd`]),
    exitSideBalance: num(a[`${exitSide}_token_balance`]),
    exitSideLiquidityUsd: num(a[`${exitSide}_token_liquidity_usd`]),
    exitSymbol: a.name.split(' / ')[tokenIsBase ? 1 : 0] ?? exitSide,
    volume24hUsd: num(a.volume_usd?.h24),
    sells24h: a.transactions?.h24?.sells ?? null,
    buys24h: a.transactions?.h24?.buys ?? null,
    priceChange24h: num(a.price_change_percentage?.h24),
    endpoints: [
      `/onchain/networks/solana/tokens/${token.mainnetMint}/pools`,
      `/onchain/networks/solana/pools/${a.address}?include_composition=true`,
    ],
  }
}

/** Full quote for an envelope: live VND value, exit check and the policy decision. */
export async function quoteEnvelope(env) {
  const token = tokenBySymbol(env.tokenSymbol)
  const [fx, market] = await Promise.all([usdcVnd(), token ? tokenMarket(token) : null])
  const fetchedAt = Math.floor(Date.now() / 1000)
  const quoteAgeSec = Math.max(0, fetchedAt - fx.lastUpdatedAt)
  const policy = evaluatePolicy({
    floorVnd: env.floorVnd,
    token: market && market.priceUsd != null ? { ...market, amount: env.tokenAmount } : null,
    vndPerUsd: fx.vndPerUsd,
    usdcVnd: fx.usdcVnd,
    fallbackUsdc: env.fallbackUsdc,
    quoteAgeSec,
  })
  return {
    fetchedAt: new Date(fetchedAt * 1000).toISOString(),
    attribution: 'Data by CoinGecko API',
    fx,
    market,
    policy,
  }
}
