// Gift policy shared by the proxy server and the Android app (the app runs it offline at the tap).
// Pure functions only: no I/O, so the same code is unit-tested with `node --test`.

export const POLICY = {
  maxPassportAgeSec: 6 * 60 * 60, // an offline phone may price gifts from a passport up to 6 h old
  minExitDepthUsd: 5_000, // liquidity on the side you receive when selling, in the deepest pool
  maxShareOfExitDepth: 0.02, // one envelope may be at most 2% of that side
  maxModeledImpact: 0.05, // constant-product modeled price impact of selling the whole gift
}

/** Max token amount sellable into a constant-product reserve x under impact i: a/(x+a) <= i. */
export function maxSellable(giftSideBalance, impact = POLICY.maxModeledImpact) {
  if (!(giftSideBalance > 0)) return 0
  return (giftSideBalance * impact) / (1 - impact)
}

/**
 * Is a token giftable, and how big may one envelope be?
 * `entry` is one token entry from a signed price passport.
 * Base assets (SOL, USDC) are priced by CoinGecko /simple/price and are always liquid enough.
 */
export function giftability(entry, passportAgeSec, policy = POLICY) {
  const checks = []
  const add = (id, label, pass, detail) => checks.push({ id, label, pass, detail })
  add('fresh', 'Price passport is recent', passportAgeSec <= policy.maxPassportAgeSec, `${age(passportAgeSec)} old (max ${age(policy.maxPassportAgeSec)})`)
  if (!entry || !(entry.priceUsd > 0)) {
    add('price', 'CoinGecko has a price', false, 'No price or pool on CoinGecko')
    return { giftable: false, capTokens: 0, capUsd: 0, checks }
  }
  if (entry.kind === 'base') {
    add('base', 'Major asset', true, `Priced by CoinGecko /simple/price`)
    const ok = checks.every((c) => c.pass)
    return { giftable: ok, capTokens: Infinity, capUsd: Infinity, checks }
  }
  add(
    'depth',
    'Exit side has enough depth',
    entry.exitSideLiquidityUsd >= policy.minExitDepthUsd,
    `$${num(entry.exitSideLiquidityUsd)} of ${entry.exitSymbol ?? 'quote'} in ${entry.poolName ?? 'the deepest pool'} (min $${num(policy.minExitDepthUsd)})`,
  )
  const byImpact = maxSellable(entry.giftSideBalance, policy.maxModeledImpact)
  const byShare = (entry.exitSideLiquidityUsd * policy.maxShareOfExitDepth) / entry.priceUsd
  const capTokens = Math.max(0, Math.min(byImpact, byShare))
  const giftable = checks.every((c) => c.pass)
  return { giftable, capTokens: giftable ? capTokens : 0, capUsd: giftable ? capTokens * entry.priceUsd : 0, checks }
}

/**
 * Check one concrete envelope: `amount` tokens of `entry`, valued with the passport's FX.
 * Returns value in every passport fiat, the modeled impact and whether it is within the cap.
 */
export function checkEnvelope(amount, entry, passport, nowSec, policy = POLICY) {
  const ageSec = Math.max(0, nowSec - passport.fetchedAt)
  const g = giftability(entry, ageSec, policy)
  const valueUsd = entry && entry.priceUsd > 0 ? amount * entry.priceUsd : null
  const impact = entry?.kind === 'base' ? 0 : entry?.giftSideBalance > 0 ? amount / (entry.giftSideBalance + amount) : 1
  const withinCap = g.giftable && amount <= g.capTokens * (1 + 1e-9)
  return {
    ...g,
    ageSec,
    valueUsd,
    value: valueUsd == null ? null : fiatValues(valueUsd, passport.fx),
    modeledImpact: impact,
    withinCap,
    ok: g.giftable && withinCap,
  }
}

/** USD -> each fiat using CoinGecko usd-coin rates (fx[ccy] = units of ccy per 1 USD). */
export function fiatValues(usd, fx) {
  const out = {}
  for (const [ccy, rate] of Object.entries(fx)) out[ccy] = usd * rate
  return out
}

function num(n) {
  return Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : '∞'
}
function age(s) {
  if (s < 90) return `${Math.round(s)}s`
  if (s < 5400) return `${Math.round(s / 60)} min`
  return `${(s / 3600).toFixed(1)} h`
}
export { age as formatAge }
