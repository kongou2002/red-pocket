// Lucky pocket math and memos. Pure and unit-tested (test/pocket.test.ts).
//
// Fairness (commit-reveal): the host draws a secret seed and commits sha256(seed) in the setup transaction memo
// before anyone joins. The share amounts are fixed by the seed; which share a joiner gets is picked by
// H(seed | joiner entropy | k), where the joiner sends fresh entropy when they tap Join. The host can't predict the
// entropy, the joiner can't see the seed. Each payout memo carries the joiner's entropy and the end transaction
// reveals the seed, so anyone can recompute the draw.
import { sha256 } from '@noble/hashes/sha256'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils'

export type Split = 'lucky' | 'equal'
export const POCKET_MAX_PEOPLE = 6
export const POCKET_MAX_USD = 100

const enc = new TextEncoder()
const u32 = (b: Uint8Array) => ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0

export function commitOf(seedHex: string): string {
  return bytesToHex(sha256(enc.encode(`redpocket:pocket:${seedHex}`))).slice(0, 32)
}

/** Share amounts (raw units) fixed by the seed. Every share is at least 1 raw unit; they sum to totalRaw exactly. */
export function splitShares(totalRaw: bigint, n: number, split: Split, seedHex: string): bigint[] {
  if (n < 1 || BigInt(n) > totalRaw) throw new Error('pocket too small for that many people')
  if (split === 'equal') {
    const each = totalRaw / BigInt(n)
    const out = Array.from({ length: n }, () => each)
    out[0] += totalRaw - each * BigInt(n)
    return out
  }
  // weights in [0.25, 1.25): the luckiest share is at most ~5x the smallest
  const w = Array.from({ length: n }, (_, i) => 250_000n + BigInt(u32(sha256(enc.encode(`${seedHex}:w:${i}`))) % 1_000_000))
  const sum = w.reduce((a, b) => a + b, 0n)
  const out = w.map((x) => {
    const v = (totalRaw * x) / sum
    return v > 0n ? v : 1n
  })
  const diff = totalRaw - out.reduce((a, b) => a + b, 0n)
  // put rounding dust on the largest share so no share drops below 1
  let big = 0
  out.forEach((v, i) => (v > out[big] ? (big = i) : 0))
  out[big] += diff
  return out
}

/** Which of the remaining shares the k-th joiner (0-based) gets. */
export function pickIndex(seedHex: string, entropyHex: string, k: number, remaining: number): number {
  return u32(sha256(enc.encode(`${seedHex}:${entropyHex}:${k}`))) % remaining
}

/** Replay a whole draw: the shares each joiner got, in join order. */
export function replayDraw(totalRaw: bigint, n: number, split: Split, seedHex: string, entropies: string[]): bigint[] {
  const left = splitShares(totalRaw, n, split, seedHex)
  return entropies.map((e, k) => left.splice(pickIndex(seedHex, e, k, left.length), 1)[0])
}

export function newSeed(rand: (n: number) => Uint8Array): string {
  return bytesToHex(rand(16))
}
export function newEntropy(rand: (n: number) => Uint8Array): string {
  return bytesToHex(rand(4))
}
export const isHex = (s: unknown, len: number) => typeof s === 'string' && s.length === len && /^[0-9a-f]+$/.test(s)

export function setupMemo(p: { n: number; split: Split; commit: string }): string {
  return `redpocket:pocket v1 n=${p.n} split=${p.split} commit=${p.commit}`
}
export function endMemo(seedHex: string): string {
  hexToBytes(seedHex) // throws on bad hex
  return `redpocket:pocket-end v1 seed=${seedHex}`
}
/** Greeting carried in each payout's gift memo (fits the 60-char msg). */
export function payoutMsg(k: number, n: number, entropyHex: string): string {
  return `Lucky pocket ${k}/${n} e=${entropyHex}`
}
export function parsePayoutMsg(msg: string | null | undefined): { k: number; n: number; entropy: string } | null {
  const m = /^Lucky pocket (\d+)\/(\d+) e=([0-9a-f]{8})$/.exec(msg ?? '')
  return m ? { k: Number(m[1]), n: Number(m[2]), entropy: m[3] } : null
}
