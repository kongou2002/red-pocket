// Red Pocket proxy configuration. Everything here is public; secrets come from .env only.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// Minimal .env loader so the server needs no extra dependency. Never logs values.
export function loadEnv() {
  const file = path.join(ROOT, '.env')
  if (!fs.existsSync(file)) return
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}
loadEnv()

export const PORT = Number(process.env.PORT ?? 8787)
export const RPC_URL = process.env.SOLANA_RPC_URL ?? 'https://api.devnet.solana.com'
export const VENUE_KEYPAIR = process.env.VENUE_KEYPAIR ?? path.join(ROOT, '.keys', 'venue.json')
export const DATA_DIR = process.env.DATA_DIR ?? path.join(ROOT, 'server', 'data')

// Existing devnet test-USDC faucet program (shared Long Tail infrastructure).
export const FAUCET_PROGRAM_ID = '4h1gg4BpPJezc71fKt9uh8xXFrLzYVbsBZTGudzxSwCr'
export const TEST_USDC_MINT = 'EFro9X1hsDcxiGkefaUKZraSDdSXwQP77Yn42aTSrTgS'
export const TEST_USDC_DECIMALS = 6

// Giftable tokens. Each is a devnet *mirror* mint (created by `npm run venue -- setup`, minted by the venue)
// whose value is quoted from the real mainnet token on CoinGecko. Mirror mints are stored in data/mirrors.json.
export const GIFT_TOKENS = [
  { symbol: 'SKR', name: 'Seeker', mainnetMint: 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3', decimals: 6 },
  { symbol: 'BONK', name: 'Bonk', mainnetMint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', decimals: 5 },
  { symbol: 'JUP', name: 'Jupiter', mainnetMint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', decimals: 6 },
  { symbol: 'WIF', name: 'dogwifhat', mainnetMint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', decimals: 6 },
]

// Claim policy. The preferred token is only authorized when every check passes; otherwise the
// permit authorizes the test-USDC fallback (if that still meets the floor).
export const POLICY = {
  maxQuoteAgeSec: 15 * 60, // CoinGecko data older than this is treated as unknown
  minExitDepthUsd: 5_000, // liquidity on the side you would sell into, in the deepest pool
  maxShareOfExitDepth: 0.02, // the gift may be at most 2% of that side
  maxModeledImpact: 0.03, // constant-product modeled price impact of selling the whole gift
}

// How a new envelope is sized from the sender's VND floor at creation time.
export const SIZING = {
  tokenBuffer: 1.25, // preferred token amount = 125% of the floor at today's price
  fallbackBuffer: 1.02, // test-USDC fallback = 102% of the floor at today's USDC/VND quote
}

export const PERMIT_TTL_SEC = 120
