// Public configuration shared by the Go backend, the app and the tests. No secrets here.

/** ed25519 public key of the backend's price-passport signer (pinned in the app). */
export const PASSPORT_PUBKEY = '9mJ2ezB1g5MkMwXfuwLeNLfTm5Nf2r1v7iQ7g8JUmyYf'

/** Venue key: pays setup fees and nonce-account rent on devnet. */
export const VENUE_PUBKEY = 'EpTyedL39NPgeKbtBR62hABdyLiEjhkmMtbz5znFKg3T'

export const TEST_USDC_MINT = 'EFro9X1hsDcxiGkefaUKZraSDdSXwQP77Yn42aTSrTgS'
export const FAUCET_PROGRAM_ID = '4h1gg4BpPJezc71fKt9uh8xXFrLzYVbsBZTGudzxSwCr'

/** Envelopes are promised and valued in USD. */
export const FIATS = ['usd']

export type GiftToken = {
  symbol: string
  name: string
  coingeckoId: string
  mainnetMint: string
  /** 'native' for SOL, otherwise the devnet mint address */
  devnetMint: string
  decimals: number
}

/**
 * Giftable assets: devnet SOL and devnet test USDC. Prices come from CoinGecko /simple/price; the exit check
 * uses CoinGecko onchain data for the real mainnet mint (deepest pool, per-side composition).
 */
export const GIFT_TOKENS: GiftToken[] = [
  {
    symbol: 'SOL',
    name: 'SOL (devnet)',
    coingeckoId: 'solana',
    mainnetMint: 'So11111111111111111111111111111111111111112',
    devnetMint: 'native',
    decimals: 9,
  },
  {
    symbol: 'USDC',
    name: 'Test USDC (devnet)',
    coingeckoId: 'usd-coin',
    mainnetMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    devnetMint: TEST_USDC_MINT,
    decimals: 6,
  },
]

export function tokenByDevnetMint(mint: string): GiftToken | undefined {
  return GIFT_TOKENS.find((t) => t.devnetMint === mint)
}
export function tokenBySymbol(symbol: string): GiftToken | undefined {
  return GIFT_TOKENS.find((t) => t.symbol === symbol)
}
