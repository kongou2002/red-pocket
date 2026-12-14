// What this wallet holds, valued with the signed CoinGecko passport. Shared by Home, Coins and Give.
import { useMemo } from 'react'
import { GIFT_TOKENS, clusterMint } from '@/shared/tokens'
import { useEngine } from './engine'

export const COIN_LOOK: Record<string, { color: string; glyph: string }> = {
  SOL: { color: '#9945FF', glyph: '◎' },
  USDC: { color: '#2775CA', glyph: '$' },
  BONK: { color: '#F7A600', glyph: 'B' },
  WIF: { color: '#C8A27A', glyph: 'W' },
}
export const lookOf = (sym: string) => COIN_LOOK[sym] ?? { color: '#B9B0A6', glyph: (sym[0] ?? '?').toUpperCase() }

export { fmtPrice, fmtQty } from '@/shared/format'

export type Holding = { symbol: string; name: string; qty: number; usd: number; priceUsd: number; change24h: number | null; mint: string }

export function useHoldings() {
  const passport = useEngine((s) => s.passport)
  const balances = useEngine((s) => s.balances)
  const cluster = useEngine((s) => s.settings.cluster)
  return useMemo(() => {
    const body = passport ? JSON.parse(passport.signed.body) : null
    const rows: Holding[] = GIFT_TOKENS.map((t) => {
      const entry = body?.tokens?.find((e: any) => e.symbol === t.symbol)
      const mint = clusterMint(t, cluster)
      const qty = Number(BigInt(balances[mint] ?? '0')) / 10 ** t.decimals
      const priceUsd = entry?.priceUsd ?? 0
      // USDC's entry carries its pool's change, not a coin move: show none for the stablecoin
      const change24h = t.symbol === 'USDC' ? null : (entry?.priceChange24h ?? null)
      return { symbol: t.symbol, name: t.name, qty, usd: qty * priceUsd, priceUsd, change24h, mint }
    })
    const total = rows.reduce((a, r) => a + r.usd, 0)
    // value-weighted 24h change of what is held (the stablecoin counts as flat)
    const change = total > 0 && rows.some((r) => r.usd > 0 && r.change24h != null) ? rows.reduce((a, r) => a + r.usd * (r.change24h ?? 0), 0) / total : null
    return { rows, total, change, fetchedAt: body?.fetchedAt as number | undefined, cluster }
  }, [passport, balances, cluster])
}
