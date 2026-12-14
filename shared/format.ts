// Number and address formatting shared by the app and the tests (no React Native imports).

const trim = (x: number) => Number(x.toFixed(x >= 100 ? 1 : 2)).toString()

/** Coin quantities: 1M and up abbreviated (3.64M), thousands grouped, small amounts with up to 4 decimals. */
export function fmtQty(v: number, symbol?: string): string {
  const a = Math.abs(v)
  const n =
    a >= 1e9
      ? `${trim(v / 1e9)}B`
      : a >= 1e6
        ? `${trim(v / 1e6)}M`
        : a >= 1000
          ? Math.round(v).toLocaleString('en-US')
          : a >= 1
            ? v.toLocaleString('en-US', { maximumFractionDigits: 4 })
            : v === 0
              ? '0'
              : Number(v.toPrecision(4)).toString()
  return symbol ? `${n} ${symbol}` : n
}

/** Coin prices: enough significant digits for meme coins ($0.0000189). */
export function fmtPrice(v: number): string {
  if (v >= 1) return `$${v.toFixed(2)}`
  if (v >= 0.01) return `$${v.toFixed(3)}`
  if (v >= 0.0001) return `$${v.toFixed(5)}`
  return `$${Number(v.toPrecision(3)).toFixed(10).replace(/0+$/, '')}`
}

export const shortAddr = (s?: string | null, n = 4) => (s ? `${s.slice(0, n)}…${s.slice(-n)}` : '')
