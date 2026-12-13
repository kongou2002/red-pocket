// Radio identity helpers. Pure, unit-tested in test/security.test.ts.
import { sha256 } from '@noble/hashes/sha256'

export type Endpoint = { id: string; name: string }
export type Neighbour = { id: string; name: string }

/**
 * Nearby endpoint names are "name|radioId" and fully attacker-controlled. If two endpoints claim the same radio id,
 * one of them is impersonating the other: drop BOTH (we cannot tell which is real) and report it.
 */
export function resolveNeighbours(endpoints: Endpoint[]): { neighbours: (Neighbour & { endpoint: string })[]; dropped: string[] } {
  const byId = new Map<string, (Neighbour & { endpoint: string })[]>()
  for (const e of endpoints) {
    const raw = String(e.name)
    const cut = raw.lastIndexOf('|')
    const name = (cut >= 0 ? raw.slice(0, cut) : raw).slice(0, 24) || 'Phone'
    const id = cut >= 0 ? raw.slice(cut + 1) : ''
    const key = id || `ep:${e.id}`
    byId.set(key, [...(byId.get(key) ?? []), { id: key, name, endpoint: e.id }])
  }
  const neighbours: (Neighbour & { endpoint: string })[] = []
  const dropped: string[] = []
  for (const [id, list] of byId) {
    if (list.length === 1) neighbours.push(list[0])
    else dropped.push(id)
  }
  return { neighbours, dropped }
}

// 64 easy-to-say, visually distinct emoji.
const EMOJI = [
  '🐯', '🍊', '🌙', '🐼', '🍉', '⭐', '🐙', '🌵', '🍄', '🐸', '🎈', '🔥', '🌊', '🍋', '🐳', '🌻',
  '🦊', '🍇', '⚡', '🐝', '🍩', '🌈', '🐢', '🎲', '🍒', '🦋', '🍕', '❄️', '🐧', '🌶️', '🎵', '🦄',
  '🍓', '🐨', '🚀', '🍀', '🐬', '🧲', '🍦', '🦁', '🌸', '🐞', '🎁', '🍔', '🦉', '🌍', '🥝', '🐰',
  '⚓', '🍪', '🦀', '🎯', '🌽', '🐘', '🔔', '🍑', '🦜', '🧊', '🥥', '🐿️', '🎸', '🍁', '🦒', '💎',
]

/** 3-emoji code from sha256(wallet): both phones show it so people can check they are paying the right person. */
export function fingerprint(wallet: string): string {
  const h = sha256(new TextEncoder().encode(`redpocket:fp:${wallet}`))
  return [h[0], h[1], h[2]].map((b) => EMOJI[b % 64]).join('')
}

/** Random radio id: a fresh one each time the radio starts, so phones can't be tracked across sessions. */
export function newRadioId(rand: (n: number) => Uint8Array): string {
  return Array.from(rand(6), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Largest radio frame accepted or sent (a gift packet is ~3.5 KB). Bigger frames are dropped unread. */
export const MAX_FRAME_BYTES = 8 * 1024

export function utf8Length(s: string): number {
  let n = 0
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c < 0x80) n += 1
    else if (c < 0x800) n += 2
    else if (c >= 0xd800 && c <= 0xdbff) {
      n += 4
      i++
    } else n += 3
  }
  return n
}

export const frameTooBig = (text: string) => text.length > MAX_FRAME_BYTES || utf8Length(text) > MAX_FRAME_BYTES

/** Most packets this phone carries for strangers; the oldest relay packets go first. Own gifts are never evicted. */
export const MAX_RELAY_PACKETS = 200

export function relayEvictions(records: { id: string; role: string; firstSeen: number }[], max = MAX_RELAY_PACKETS): string[] {
  const relays = records.filter((r) => r.role === 'relay').sort((a, b) => a.firstSeen - b.firstSeen)
  return relays.slice(0, Math.max(0, relays.length - max)).map((r) => r.id)
}
