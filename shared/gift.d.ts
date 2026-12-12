export const MEMO_PROGRAM_ID: any
export const DEFAULT_TTL: number
export const MAX_PACKET_AGE_SEC: number
export function snapshotHash(signed: any): string
export function fmtRate(price: number): string
export function giftMemo(p: { usd: number; rate: number; snap: string; msg?: string }): string
export function parseGiftMemo(text: string | null): { usd: number; rateStr: string; rate: number; snap: string; msg: string } | null
export function buildGiftTx(p: any): import('@solana/web3.js').VersionedTransaction
export function inspectGiftTx(b64: string): any
export function paysOwner(transfer: any, owner: string): boolean
export function makePacket(p: any): any
export function verifyPacket(packet: any, nowSec?: number, pinned?: string): { ok: boolean; errors: string[]; gift: any; snapshot: any; latest: any }
export function giftValue(gift: any, passport: any): { symbol: string; amount: number; usd: number; fetchedAt: number; entry: any } | null
export function toB64(u8: Uint8Array): string
export function fromB64(s: string): Uint8Array
