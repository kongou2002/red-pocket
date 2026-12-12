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

export const PORT = Number(process.env.PORT ?? 8790)
export const RPC_URL = process.env.SOLANA_RPC_URL ?? 'https://api.devnet.solana.com'
export const VENUE_KEYPAIR = process.env.VENUE_KEYPAIR ?? path.join(ROOT, '.keys', 'venue.json')
export const DATA_DIR = process.env.DATA_DIR ?? path.join(ROOT, 'server', 'data')

export const PASSPORT_KEYPAIR = process.env.PASSPORT_KEYPAIR ?? path.join(ROOT, '.keys', 'passport.json')
export { FAUCET_PROGRAM_ID, TEST_USDC_MINT, GIFT_TOKENS, FIATS, PASSPORT_PUBKEY } from '../shared/tokens.js'
export const TEST_USDC_DECIMALS = 6

// Offline-readiness grant made by the venue on devnet when a giver prepares for offline gifting.
export const SETUP = {
  nonceAccounts: 3, // one durable nonce per offline envelope in flight
  gasLamports: 30_000_000, // 0.03 devnet SOL for fees + recipient token-account rent
  mirrorGrantUsd: 40, // each mirror token is granted worth about $40 at the current CoinGecko price
  cooldownSec: 120,
}
export const MESH_PORT = Number(process.env.MESH_PORT ?? 8791)
