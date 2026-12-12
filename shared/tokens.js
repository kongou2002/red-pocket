// Public configuration shared by the proxy and the app. No secrets here.

// ed25519 public key of the proxy's price-passport signer (pinned in the app).
export const PASSPORT_PUBKEY = '9mJ2ezB1g5MkMwXfuwLeNLfTm5Nf2r1v7iQ7g8JUmyYf'

// Venue key: pays setup fees and is the mint authority of the devnet mirror tokens.
export const VENUE_PUBKEY = 'EpTyedL39NPgeKbtBR62hABdyLiEjhkmMtbz5znFKg3T'

export const TEST_USDC_MINT = 'EFro9X1hsDcxiGkefaUKZraSDdSXwQP77Yn42aTSrTgS'
export const FAUCET_PROGRAM_ID = '4h1gg4BpPJezc71fKt9uh8xXFrLzYVbsBZTGudzxSwCr'

// Lunar New Year is pan-Asian: fiat currencies the passport carries.
export const FIATS = ['vnd', 'cny', 'krw', 'sgd', 'hkd', 'twd', 'php', 'myr', 'thb', 'idr', 'usd']

/**
 * Giftable assets. `kind: 'base'` = priced by CoinGecko /simple/price (always liquid).
 * `kind: 'spl'` = devnet mirror of a real mainnet token; price + exit depth come from CoinGecko onchain
 * data for the mainnet mint, and the devnet mirror is what actually moves on devnet.
 */
export const GIFT_TOKENS = [
  { symbol: 'SOL', name: 'Solana', kind: 'base', coingeckoId: 'solana', devnetMint: 'native', decimals: 9 },
  { symbol: 'USDC', name: 'Test USDC', kind: 'base', coingeckoId: 'usd-coin', devnetMint: TEST_USDC_MINT, decimals: 6 },
  { symbol: 'SKR', name: 'Seeker', kind: 'spl', mainnetMint: 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3', devnetMint: 'B8ud69UheduK23Zaq9iyndPWgPdbnwaKuR89UBtxzyur', decimals: 6 },
  { symbol: 'BONK', name: 'Bonk', kind: 'spl', mainnetMint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', devnetMint: '8xMf5Xovhj1NTf2BHnkj76AiREvH3qMgSS18gkSvqqVr', decimals: 5 },
  { symbol: 'JUP', name: 'Jupiter', kind: 'spl', mainnetMint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', devnetMint: 'CtugstoC7C4ggcNf1gciawmT6LGDgMRiuFBjj2p8qsP', decimals: 6 },
  { symbol: 'WIF', name: 'dogwifhat', kind: 'spl', mainnetMint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', devnetMint: 'ExagPq2Q3bbuXFjsdYDdkTYBK3WqCXcjHvKyXBFQiHK4', decimals: 6 },
  // A real long-tail pump.fun token with a thin pool: shows the exit check blocking a gift.
  { symbol: 'MOE', name: 'Moe (long tail)', kind: 'spl', mainnetMint: 'AEtWwKRUfvgyMVDWLvNYgeTiVAC1YfRujmyssrG6pump', devnetMint: 'GvBvMq78woh9hTNUfX56CMCGFaJjgWRdMh4Cz1GLr9rM', decimals: 6 },
]

export function tokenByDevnetMint(mint) {
  return GIFT_TOKENS.find((t) => t.devnetMint === mint)
}
export function tokenBySymbol(symbol) {
  return GIFT_TOKENS.find((t) => t.symbol === symbol)
}
