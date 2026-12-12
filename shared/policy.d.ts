export const POLICY: { maxPassportAgeSec: number; minExitDepthUsd: number; maxShareOfExitDepth: number; maxModeledImpact: number }
export function maxSellable(giftSideBalance: number, impact?: number): number
export function giftability(entry: any, ageSec: number, policy?: any): { giftable: boolean; capTokens: number; capUsd: number; checks: { id: string; label: string; pass: boolean; detail: string }[] }
export function checkEnvelope(amount: number, entry: any, passport: any, nowSec: number, policy?: any): any
export function formatAge(s: number): string
