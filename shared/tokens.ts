// Public configuration shared by the Go backend, the app and the tests. No secrets here.

/** ed25519 public key of the backend's price-passport signer (pinned in the app). */
export const PASSPORT_PUBKEY = '9mJ2ezB1g5MkMwXfuwLeNLfTm5Nf2r1v7iQ7g8JUmyYf'

/** Devnet-only venue key: funds the devnet test-SOL grant and pays the test-USDC faucet fee. Never used on mainnet. */
export const VENUE_PUBKEY = 'EpTyedL39NPgeKbtBR62hABdyLiEjhkmMtbz5znFKg3T'

export const TEST_USDC_MINT = 'EFro9X1hsDcxiGkefaUKZraSDdSXwQP77Yn42aTSrTgS'
/** Devnet stand-ins for meme coins (venue is the mint authority), priced from the real mainnet coins. */
export const TEST_BONK_MINT = '5zGNxBZs2QovfNsbovKRoR9R7BHjwxYLftsDm74SEr6H'
export const TEST_WIF_MINT = '4yKhyBszmTZGGUmpvLX4W7dFeKvYQWvzgRszcM3RoZFe'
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
  {
    symbol: 'BONK',
    name: 'Test BONK (devnet)',
    coingeckoId: 'bonk',
    mainnetMint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    devnetMint: TEST_BONK_MINT,
    decimals: 5,
  },
  {
    symbol: 'WIF',
    name: 'Test WIF (devnet)',
    coingeckoId: 'dogwifcoin',
    mainnetMint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
    devnetMint: TEST_WIF_MINT,
    decimals: 6,
  },
]

export function tokenByDevnetMint(mint: string): GiftToken | undefined {
  return GIFT_TOKENS.find((t) => t.devnetMint === mint)
}
export function tokenBySymbol(symbol: string): GiftToken | undefined {
  return GIFT_TOKENS.find((t) => t.symbol === symbol)
}

/** Solana clusters the app can run on. Mainnet is the release default; devnet stays available for judges. */
export type Cluster = 'mainnet-beta' | 'devnet'
export const CLUSTERS: Record<Cluster, { label: string; mwaChain: 'solana:mainnet' | 'solana:devnet'; explorerSuffix: string; testFaucet: boolean }> = {
  'mainnet-beta': { label: 'Mainnet', mwaChain: 'solana:mainnet', explorerSuffix: '', testFaucet: false },
  devnet: { label: 'Devnet', mwaChain: 'solana:devnet', explorerSuffix: '?cluster=devnet', testFaucet: true },
}
export const USDC_MAINNET_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'

/** The mint a gift uses on a cluster: 'native' for SOL, real USDC on mainnet, test USDC on devnet. */
export function clusterMint(t: Pick<GiftToken, 'mainnetMint' | 'devnetMint'>, cluster: Cluster): string {
  if (t.devnetMint === 'native') return 'native'
  return cluster === 'mainnet-beta' ? t.mainnetMint : t.devnetMint
}

/** Find a token by the mint seen in a transfer, on either cluster. */
export function tokenByAnyMint(mint: string): GiftToken | undefined {
  return GIFT_TOKENS.find((t) => t.devnetMint === mint || (t.devnetMint !== 'native' && t.mainnetMint === mint))
}

export function explorerTx(signature: string, cluster: Cluster): string {
  return `https://explorer.solana.com/tx/${signature}${CLUSTERS[cluster].explorerSuffix}`
}

/** What the wallet actually holds on a cluster (the signed passport names the devnet stand-ins). */
export function tokenLabel(t: { symbol: string; name: string }, cluster: Cluster): string {
  if (cluster === 'devnet') return t.name
  return t.symbol === 'SOL' ? 'SOL' : `${t.symbol} (mainnet)`
}
