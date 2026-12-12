// Verifies a signed price passport against the pinned proxy key. Works offline.
import { ed25519 } from '@noble/curves/ed25519'
import bs58 from 'bs58'
import { PASSPORT_PUBKEY } from './tokens.js'

function b64ToBytes(b64) {
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(b64, 'base64'))
  const bin = atob(b64)
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}

/**
 * @param {{body: string, sig: string, signer: string}} signed
 * @returns {{ok: true, passport: object} | {ok: false, error: string}}
 */
export function verifyPassport(signed, pinned) {
  pinned = pinned ?? PASSPORT_PUBKEY
  try {
    if (!signed || typeof signed.body !== 'string') return { ok: false, error: 'missing passport' }
    if (signed.signer !== pinned) return { ok: false, error: 'passport signed by an unknown key' }
    const ok = ed25519.verify(b64ToBytes(signed.sig), new TextEncoder().encode(signed.body), bs58.decode(pinned))
    if (!ok) return { ok: false, error: 'passport signature is invalid' }
    return { ok: true, passport: JSON.parse(signed.body) }
  } catch (e) {
    return { ok: false, error: `passport check failed: ${e?.message ?? e}` }
  }
}

/** Newest valid passport wins (used for mesh gossip). */
export function newer(a, b) {
  if (!a) return b
  if (!b) return a
  return b.fetchedAt > a.fetchedAt ? b : a
}
