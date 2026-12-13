// Verifies a signed price passport against the pinned backend key. Works offline.
import { ed25519 } from '@noble/curves/ed25519'
import bs58 from 'bs58'
import { PASSPORT_PUBKEY } from './tokens'

/** A signed snapshot: only `body` (the exact JSON string) is signed. */
export type Signed = { body: string; sig: string; signer: string; minis?: Record<string, Signed> }

/** One token entry of a passport body (CoinGecko price + deepest exit pool composition). */
export type TokenEntry = {
  symbol: string
  name: string
  coingeckoId: string
  mainnetMint: string
  devnetMint: string
  decimals: number
  priceUsd: number
  lastUpdatedAt?: number
  onchainPriceUsd?: number | null
  poolsSeen?: number
  poolAddress: string | null
  poolName?: string
  dex?: string | null
  reserveUsd?: number | null
  giftSideBalance: number
  giftSideLiquidityUsd?: number | null
  exitSideBalance?: number | null
  exitSideLiquidityUsd: number
  exitSymbol?: string
  volume24hUsd?: number | null
  sells24h?: number | null
  buys24h?: number | null
  priceChange24h?: number | null
}

export type Passport = {
  v: number
  kind?: 'mini'
  issuer: string
  source: string
  network?: string
  fetchedAt: number
  fx: Record<string, number>
  tokens: TokenEntry[]
  endpoints?: string[]
}

export type PassportCheck = { ok: true; passport: Passport; error?: undefined } | { ok: false; error: string; passport?: undefined }

function b64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(b64, 'base64'))
  const bin = atob(b64)
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}

export function verifyPassport(signed: Signed | null | undefined, pinned: string = PASSPORT_PUBKEY): PassportCheck {
  try {
    if (!signed || typeof signed.body !== 'string') return { ok: false, error: 'missing passport' }
    if (signed.signer !== pinned) return { ok: false, error: 'passport signed by an unknown key' }
    const ok = ed25519.verify(b64ToBytes(signed.sig), new TextEncoder().encode(signed.body), bs58.decode(pinned))
    if (!ok) return { ok: false, error: 'passport signature is invalid' }
    const body = JSON.parse(signed.body)
    if (typeof body?.t === 'string') return { ok: false, error: 'not a price passport' } // e.g. a settlement proof
    return { ok: true, passport: body as Passport }
  } catch (e: any) {
    return { ok: false, error: `passport check failed: ${e?.message ?? e}` }
  }
}

/** Newest passport wins. */
export function newer<T extends { fetchedAt: number }>(a: T | null | undefined, b: T | null | undefined): T | null | undefined {
  if (!a) return b
  if (!b) return a
  return b.fetchedAt > a.fetchedAt ? b : a
}
