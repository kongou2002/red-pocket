// Settlement attestations: the API looked a transaction up on the chain and signed what it saw with the pinned
// passport key, under the domain tag "redpocket:receipt:v1". A receipt relayed by another phone counts as
// "settled" only if it carries a valid attestation for THIS packet's signature and cluster. Pure + unit-tested.
import { ed25519 } from '@noble/curves/ed25519'
import bs58 from 'bs58'
import type { Signed } from './passport'
import { PASSPORT_PUBKEY, type Cluster } from './tokens'

export const RECEIPT_DOMAIN = 'redpocket:receipt:v1'
export type AttestationBody = { t: string; cluster: Cluster; sig: string; slot: number; status: 'confirmed' | 'failed'; err?: string; at: number }
export type AttestationCheck = { ok: true; body: AttestationBody } | { ok: false; error: string }

function b64(s: string): Uint8Array {
  return Uint8Array.from(Buffer.from(s, 'base64'))
}

export function verifyAttestation(att: Signed | null | undefined, expect: { signature: string; cluster: Cluster }, pinned: string = PASSPORT_PUBKEY): AttestationCheck {
  try {
    if (!att || typeof att.body !== 'string') return { ok: false, error: 'no settlement proof' }
    if (att.signer !== pinned) return { ok: false, error: 'proof signed by an unknown key' }
    if (!ed25519.verify(b64(att.sig), new TextEncoder().encode(att.body), bs58.decode(pinned))) return { ok: false, error: 'proof signature is invalid' }
    const body = JSON.parse(att.body) as AttestationBody
    if (body.t !== RECEIPT_DOMAIN) return { ok: false, error: 'not a settlement proof' }
    if (body.sig !== expect.signature) return { ok: false, error: 'proof is for another transaction' }
    if (body.cluster !== expect.cluster) return { ok: false, error: 'proof is for another network' }
    if (body.status !== 'confirmed' && body.status !== 'failed') return { ok: false, error: 'bad proof status' }
    return { ok: true, body }
  } catch (e: any) {
    return { ok: false, error: `proof check failed: ${e?.message ?? e}` }
  }
}

export type Trust = { level: 'verified'; status: 'confirmed' | 'failed'; slot: number | null; err?: string } | { level: 'hint'; reason: string }

/**
 * How much a receipt counts on this phone. 'self' means this phone checked the chain itself (it submitted, or it
 * looked the signature up); anything that only arrived over the radio needs a valid attestation.
 */
export function receiptTrust(
  receipt: { status: 'confirmed' | 'failed'; slot: number | null; err?: string; attestation?: Signed | null },
  expect: { signature: string; cluster: Cluster },
  checkedBy: 'self' | 'radio',
  pinned?: string,
): Trust {
  if (checkedBy === 'self') return { level: 'verified', status: receipt.status, slot: receipt.slot, err: receipt.err }
  const a = verifyAttestation(receipt.attestation, expect, pinned)
  if (!a.ok) return { level: 'hint', reason: a.error }
  return { level: 'verified', status: a.body.status, slot: a.body.slot, err: a.body.err }
}
