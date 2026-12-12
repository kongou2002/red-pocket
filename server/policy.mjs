// Pure claim policy: decides which gift a permit may authorize. No I/O here, so it is unit-tested.
import { POLICY } from './config.mjs'

/**
 * @param {object} p
 * @param {number} p.floorVnd           promise made by the sender ("worth at least X VND")
 * @param {object|null} p.token        market view of the preferred gift (null if no pool was found)
 * @param {number} p.token.amount       gift amount in whole tokens
 * @param {number} p.token.priceUsd     CoinGecko price of the mainnet token (deepest pool)
 * @param {number} p.token.giftSideBalance   pool balance of the gifted token
 * @param {number} p.token.exitSideLiquidityUsd liquidity on the side you would receive when selling
 * @param {number} p.vndPerUsd
 * @param {number} p.usdcVnd            price of 1 USDC in VND
 * @param {number} p.fallbackUsdc       pre-funded test-USDC fallback amount
 * @param {number} p.quoteAgeSec
 */
export function evaluatePolicy(p, policy = POLICY) {
  const checks = []
  const add = (id, label, pass, detail) => checks.push({ id, label, pass, detail })

  const fresh = p.quoteAgeSec <= policy.maxQuoteAgeSec
  add('fresh', 'CoinGecko quote is fresh', fresh, `${Math.round(p.quoteAgeSec)}s old (max ${policy.maxQuoteAgeSec}s)`)

  let preferredVnd = null
  let impact = null
  let share = null
  if (!p.token) {
    add('pool', 'A pool exists to sell into', false, 'No Solana pool found on CoinGecko')
  } else {
    const t = p.token
    const valueUsd = t.amount * t.priceUsd
    preferredVnd = valueUsd * p.vndPerUsd
    add(
      'floor',
      'Gift meets the VND floor',
      preferredVnd >= p.floorVnd,
      `${fmt(preferredVnd)} VND vs floor ${fmt(p.floorVnd)} VND`,
    )
    add(
      'depth',
      'Exit side has enough depth',
      t.exitSideLiquidityUsd >= policy.minExitDepthUsd,
      `$${fmt(t.exitSideLiquidityUsd)} on the sell side (min $${fmt(policy.minExitDepthUsd)})`,
    )
    share = t.exitSideLiquidityUsd > 0 ? valueUsd / t.exitSideLiquidityUsd : Infinity
    add(
      'share',
      'Gift is small next to that depth',
      share <= policy.maxShareOfExitDepth,
      `${pct(share)} of sell-side depth (max ${pct(policy.maxShareOfExitDepth)})`,
    )
    // Constant-product model: selling a into reserve x moves price by about a / (x + a).
    impact = t.giftSideBalance > 0 ? t.amount / (t.giftSideBalance + t.amount) : 1
    add(
      'impact',
      'Modeled sell impact is low',
      impact <= policy.maxModeledImpact,
      `${pct(impact)} modeled (max ${pct(policy.maxModeledImpact)})`,
    )
  }

  const fallbackVnd = p.fallbackUsdc * p.usdcVnd
  const preferredOk = checks.every((c) => c.pass)
  const fallbackOk = fresh && fallbackVnd >= p.floorVnd
  const decision = preferredOk ? 'preferred' : fallbackOk ? 'fallback' : 'refuse'
  const failed = checks.filter((c) => !c.pass).map((c) => c.label)
  return {
    decision,
    preferredVnd,
    fallbackVnd,
    modeledImpact: impact,
    shareOfExitDepth: share,
    checks,
    reason:
      decision === 'preferred'
        ? 'All checks passed, so the permit authorizes the preferred token.'
        : decision === 'fallback'
          ? `Failed: ${failed.join(', ')}. The permit authorizes the test-USDC fallback (${fmt(fallbackVnd)} VND).`
          : 'Neither the token nor the fallback can meet the floor right now. No permit is issued.',
  }
}

function fmt(n) {
  if (!Number.isFinite(n)) return '∞'
  return Math.round(n).toLocaleString('en-US')
}
function pct(x) {
  if (!Number.isFinite(x)) return '∞'
  return `${(x * 100).toFixed(x < 0.001 ? 4 : 2)}%`
}
