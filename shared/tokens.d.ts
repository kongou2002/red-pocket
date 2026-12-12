export const PASSPORT_PUBKEY: string
export const VENUE_PUBKEY: string
export const TEST_USDC_MINT: string
export const FAUCET_PROGRAM_ID: string
export const FIATS: string[]
export type GiftToken = { symbol: string; name: string; coingeckoId: string; mainnetMint: string; devnetMint: string; decimals: number }
export const GIFT_TOKENS: GiftToken[]
export function tokenByDevnetMint(mint: string): GiftToken | undefined
export function tokenBySymbol(symbol: string): GiftToken | undefined
