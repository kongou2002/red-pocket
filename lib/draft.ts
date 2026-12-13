// The gift being composed, shared by the Give keypad, the Nearby radar and the details sheet.
import { useSyncExternalStore } from 'react'

export type GiftDraftState = { digits: string; symbol: 'SOL' | 'USDC'; greeting: string }
let draft: GiftDraftState = { digits: '10', symbol: 'SOL', greeting: 'Happy Lunar New Year!' }
const subs = new Set<() => void>()

export function setDraft(patch: Partial<GiftDraftState>) {
  draft = { ...draft, ...patch }
  subs.forEach((f) => f())
}
export function useDraftState(): GiftDraftState {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb)
      return () => subs.delete(cb)
    },
    () => draft,
  )
}
/** Keypad input: up to 4 digits, no leading zeros. */
export function pressKey(k: string) {
  const d = k === 'del' ? draft.digits.slice(0, -1) : draft.digits + k
  setDraft({ digits: d.replace(/^0+(?=\d)/, '').slice(0, 4) })
}
