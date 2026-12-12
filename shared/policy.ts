// Gift policy run by the app offline at the tap. Pure functions only (unit-tested). All values in USD.
import type { Passport, TokenEntry } from './passport'

export type Policy = { maxPassportAgeSec: number; minExitDepthUsd: number; maxShareOfExitDepth: number; maxModeledImpact: number }

export const POLICY: Policy = {
  maxPassportAgeSec: 6 * 60 * 60, // an offline phone may price gifts from a passport up to 6 h old
  minExitDepthUsd: 5_000, // liquidity on the side you receive when selling, in the deepest pool
  maxShareOfExitDepth: 0.02, // one envelope may be at most 2% of that side
  maxModeledImpact: 0.05, // constant-product modeled price impact of selling the whole gift
}

export type Check = { id: string; label: string; pass: boolean; detail: string }
export type Giftability = { giftable: boolean; capTokens: number; capUsd: number; checks: Check[] }
export type EnvelopeCheck = Giftability & { ageSec: number; valueUsd: number | null; modeledImpact: number; withinCap: boolean; ok: boolean }

/** Max token amount sellable into a constant-product reserve x under impact i: a/(x+a) <= i. */
export function maxSellable(giftSideBalance: number, impact: number = POLICY.maxModeledImpact): number {
  if (!(giftSideBalance > 0)) return 0
  return (giftSideBalance * impact) / (1 - impact)
}

/**
 * Is a token giftable, and how big may one envelope be? `entry` is a token entry from a signed passport:
 * CoinGecko USD price plus the deepest mainnet pool's per-side composition.
 */
export function giftability(entry: TokenEntry | null | undefined, passportAgeSec: number, policy: Policy = POLICY): Giftability {
  const checks: Check[] = []
  const add = (id: string, label: string, pass: boolean, detail: string) => checks.push({ id, label, pass, detail })
  add('fresh', 'Price passport is recent', passportAgeSec <= policy.maxPassportAgeSec, `${formatAge(passportAgeSec)} old (max ${formatAge(policy.maxPassportAgeSec)})`)
  if (!entry || !(entry.priceUsd > 0)) {
    add('price', 'CoinGecko has a price', false, 'No price on CoinGecko')
    return { giftable: false, capTokens: 0, capUsd: 0, checks }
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

/** Check one concrete envelope: `amount` tokens of `entry`, priced with the passport. */
export function checkEnvelope(
  amount: number,
  entry: TokenEntry | null | undefined,
  passport: Pick<Passport, 'fetchedAt'>,
  nowSec: number,
  policy: Policy = POLICY,
): EnvelopeCheck {
  const ageSec = Math.max(0, nowSec - passport.fetchedAt)
  const g = giftability(entry, ageSec, policy)
  const valueUsd = entry && entry.priceUsd > 0 ? amount * entry.priceUsd : null
  const impact = entry && entry.giftSideBalance > 0 ? amount / (entry.giftSideBalance + amount) : 1
  const withinCap = g.giftable && amount <= g.capTokens * (1 + 1e-9)
  return { ...g, ageSec, valueUsd, modeledImpact: impact, withinCap, ok: g.giftable && withinCap }
}

function num(n: number): string {
  return Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : 'unlimited'
}

export function formatAge(s: number): string {
  if (s < 90) return `${Math.round(s)}s`
  if (s < 5400) return `${Math.round(s / 60)} min`
  return `${(s / 3600).toFixed(1)} h`
}
