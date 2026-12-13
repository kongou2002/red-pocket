// Security regressions (code review 2026-12-14). Pure modules only, no network.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { configLinkPatch, isAllowedApiUrl, sanitizeSettings } from '../shared/settings-policy'

test('#1 config deep link does nothing in a release build', () => {
  assert.equal(configLinkPatch({ proxy: 'https://evil.example', sim: 'ws://evil:1', transport: 'sim', cluster: 'mainnet-beta' }, false), null)
})

test('#1 dev builds may use the config link, release settings never enable the simulated radio', () => {
  const p = configLinkPatch({ proxy: 'http://localhost:8790/', transport: 'sim', sim: 'ws://localhost:8791' }, true)!
  assert.equal(p.settings.proxyUrl, 'http://localhost:8790')
  assert.equal(p.settings.transport, 'sim')
  assert.deepEqual(sanitizeSettings({ transport: 'sim', simUrl: 'ws://evil:1', proxyUrl: 'x' }, false), { proxyUrl: 'x' })
  assert.deepEqual(sanitizeSettings({ transport: 'nearby' }, false), { transport: 'nearby' })
})

test('#1 only the default API host is trusted without a confirm', () => {
  assert.equal(isAllowedApiUrl('https://api.channguyen.io.vn/redpocket'), true)
  assert.equal(isAllowedApiUrl('https://api.channguyen.io.vn/redpocket/'), true)
  assert.equal(isAllowedApiUrl('http://api.channguyen.io.vn/redpocket'), false)
  assert.equal(isAllowedApiUrl('https://api.channguyen.io.vn.evil.com/redpocket'), false)
  assert.equal(isAllowedApiUrl('https://evil.example/redpocket'), false)
  assert.equal(isAllowedApiUrl('https://api.channguyen.io.vn/other'), false)
  assert.equal(isAllowedApiUrl('not a url'), false)
})

// ---- #2 faucet transaction is checked before the wallet signs
import { Keypair, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction } from '@solana/web3.js'
import { checkFundTx } from '../shared/fundcheck'
import { FAUCET_PROGRAM_ID, TEST_USDC_MINT, VENUE_PUBKEY } from '../shared/tokens'

const venue = new PublicKey(VENUE_PUBKEY)
const user = Keypair.generate().publicKey
const memoIx = (t: string, s: PublicKey) => new TransactionInstruction({ programId: new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'), keys: [{ pubkey: s, isSigner: true, isWritable: false }], data: Buffer.from(t) })
const ataIx = (payer: PublicKey) =>
  new TransactionInstruction({
    programId: new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'),
    keys: [payer, Keypair.generate().publicKey, user, new PublicKey(TEST_USDC_MINT), SystemProgram.programId, new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA')].map((k, i) => ({ pubkey: k, isSigner: i === 0, isWritable: i < 2 })),
    data: Buffer.from([1]),
  })
const faucetIx = new TransactionInstruction({ programId: new PublicKey(FAUCET_PROGRAM_ID), keys: [{ pubkey: user, isSigner: true, isWritable: false }], data: Buffer.from([5]) })
function fundTx(ixs: TransactionInstruction[], payer = venue) {
  const msg = new TransactionMessage({ payerKey: payer, recentBlockhash: Keypair.generate().publicKey.toBase58(), instructions: ixs }).compileToLegacyMessage()
  return new VersionedTransaction(msg)
}
const legit = [SystemProgram.transfer({ fromPubkey: venue, toPubkey: user, lamports: 1e8 }), ataIx(venue), faucetIx, memoIx('redpocket:devnet-fund', user)]

test('#2 the real faucet transaction shape is accepted', () => {
  assert.deepEqual(checkFundTx(fundTx(legit), { wallet: user.toBase58(), cluster: 'devnet' }), { ok: true })
})

test('#2 a faucet tx that moves SOL out of the wallet is refused', () => {
  const evil = [...legit, SystemProgram.transfer({ fromPubkey: user, toPubkey: Keypair.generate().publicKey, lamports: 5e8 })]
  const r = checkFundTx(fundTx(evil), { wallet: user.toBase58(), cluster: 'devnet' })
  assert.equal(r.ok, false)
})

test('#2 token transfers, foreign programs, other fee payers and mainnet are refused', () => {
  const w = user.toBase58()
  const tokenTransfer = new TransactionInstruction({
    programId: new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'),
    keys: [Keypair.generate().publicKey, Keypair.generate().publicKey, user].map((k, i) => ({ pubkey: k, isSigner: i === 2, isWritable: i < 2 })),
    data: Buffer.from([3, 1, 0, 0, 0, 0, 0, 0, 0]),
  })
  assert.equal(checkFundTx(fundTx([...legit, tokenTransfer]), { wallet: w, cluster: 'devnet' }).ok, false)
  const foreign = new TransactionInstruction({ programId: Keypair.generate().publicKey, keys: [], data: Buffer.from([]) })
  assert.equal(checkFundTx(fundTx([...legit, foreign]), { wallet: w, cluster: 'devnet' }).ok, false)
  assert.equal(checkFundTx(fundTx(legit, user), { wallet: w, cluster: 'devnet' }).ok, false)
  assert.equal(checkFundTx(fundTx(legit), { wallet: w, cluster: 'mainnet-beta' }).ok, false)
  const assign = SystemProgram.assign({ accountPubkey: user, programId: Keypair.generate().publicKey })
  assert.equal(checkFundTx(fundTx([...legit, assign]), { wallet: w, cluster: 'devnet' }).ok, false)
})

// ---- #3 receipts count only with an API attestation (or this phone's own chain check)
import { ed25519 } from '@noble/curves/ed25519'
import bs58 from 'bs58'
import { receiptTrust, verifyAttestation } from '../shared/receipt'
import { verifyPassport } from '../shared/passport'

const apiKey = ed25519.utils.randomPrivateKey()
const apiPub = bs58.encode(ed25519.getPublicKey(apiKey))
const signBody = (o: object) => {
  const body = JSON.stringify(o)
  return { body, sig: Buffer.from(ed25519.sign(new TextEncoder().encode(body), apiKey)).toString('base64'), signer: apiPub }
}
const att = (sig: string, status = 'confirmed', cluster = 'devnet') => signBody({ t: 'redpocket:receipt:v1', cluster, sig, slot: 77, status, at: 1 })
const expect = { signature: 'SIG_A', cluster: 'devnet' as const }

test('#3 a forged "confirmed" receipt without a proof is only a hint', () => {
  const t = receiptTrust({ status: 'confirmed', slot: 1 }, expect, 'radio', apiPub)
  assert.equal(t.level, 'hint')
})

test('#3 proofs for another tx, another network, another key or a tampered body are refused', () => {
  assert.equal(receiptTrust({ status: 'confirmed', slot: 1, attestation: att('SIG_B') }, expect, 'radio', apiPub).level, 'hint')
  assert.equal(receiptTrust({ status: 'confirmed', slot: 1, attestation: att('SIG_A', 'confirmed', 'mainnet-beta') }, expect, 'radio', apiPub).level, 'hint')
  assert.equal(verifyAttestation(att('SIG_A'), expect).ok, false) // pinned production key, signed by another key
  const tampered = { ...att('SIG_A'), body: att('SIG_A').body.replace('"slot":77', '"slot":78') }
  assert.equal(verifyAttestation(tampered, expect, apiPub).ok, false)
  const wrongDomain = signBody({ t: 'redpocket:passport', cluster: 'devnet', sig: 'SIG_A', slot: 1, status: 'confirmed', at: 1 })
  assert.equal(verifyAttestation(wrongDomain, expect, apiPub).ok, false)
})

test('#3 a valid proof wins over what the radio message claims', () => {
  const t = receiptTrust({ status: 'confirmed', slot: 999, attestation: att('SIG_A', 'failed') }, expect, 'radio', apiPub)
  assert.deepEqual(t.level === 'verified' && [t.status, t.slot], ['failed', 77])
  assert.equal(receiptTrust({ status: 'confirmed', slot: 5 }, expect, 'self').level, 'verified')
})

test('#3 a settlement proof can never pass as a price passport', () => {
  assert.equal(verifyPassport(att('SIG_A'), apiPub).ok, false)
})

// ---- #5 recipient spoofing over Nearby
import { fingerprint, newRadioId, resolveNeighbours } from '../shared/peers'

test('#5 two endpoints claiming the same radio id are both dropped', () => {
  const r = resolveNeighbours([
    { id: 'E1', name: 'Bao|abc123' },
    { id: 'E2', name: 'Bao|abc123' }, // impostor copying Bao's radio id
    { id: 'E3', name: 'Chi|def456' },
  ])
  assert.deepEqual(r.dropped, ['abc123'])
  assert.deepEqual(r.neighbours.map((n) => [n.id, n.name, n.endpoint]), [['def456', 'Chi', 'E3']])
})

test('#5 names cannot smuggle a radio id: the id is after the LAST bar', () => {
  const r = resolveNeighbours([{ id: 'E1', name: 'Bao|abc123|evil' }])
  assert.equal(r.neighbours[0].id, 'evil')
  assert.equal(r.neighbours[0].name, 'Bao|abc123')
})

test('#5 the 3-emoji code is stable per wallet and differs between wallets', () => {
  const a = Keypair.generate().publicKey.toBase58()
  const b = Keypair.generate().publicKey.toBase58()
  assert.equal(fingerprint(a), fingerprint(a))
  assert.notEqual(fingerprint(a), fingerprint(b))
  assert.equal([...new Intl.Segmenter().segment(fingerprint(a))].length, 3)
})

test('#6 radio ids are fresh random values', () => {
  const rnd = (n: number) => Uint8Array.from({ length: n }, () => Math.floor(Math.random() * 256))
  assert.notEqual(newRadioId(rnd), newRadioId(rnd))
  assert.match(newRadioId(rnd), /^[0-9a-f]{12}$/)
})

// ---- #7 hops carry random tokens only; no names, radio ids or wallets travel with a packet
import { hopToken, sanitizePacket, type Packet } from '../shared/gift'

test('#7 a forwarded packet keeps only anonymous hop tokens and the giver name', () => {
  const dirty = {
    v: 2,
    id: 'x',
    cluster: 'devnet',
    signedTx: 'tx',
    priceSnapshot: { body: '{}', sig: '', signer: '' },
    hopPath: [{ tok: 'aa', online: false, at: 1, peer: 'radio-id', name: 'Lan' }],
    ttl: 3,
    createdAt: 1,
    meta: { from: { name: 'Lan', wallet: 'W1' }, to: { name: 'Bao', wallet: 'W2' }, symbol: 'USDC' },
    extra: 'smuggled',
  } as unknown as Packet
  const clean = sanitizePacket(dirty)
  const json = JSON.stringify(clean)
  for (const leak of ['radio-id', 'Bao', 'W1', 'W2', 'smuggled', '"peer"', '"to"']) assert.ok(!json.includes(leak), leak)
  assert.deepEqual(clean.hopPath, [{ tok: 'aa', online: false, at: 1 }])
  assert.deepEqual(clean.meta, { from: { name: 'Lan' }, symbol: 'USDC' })
})

test('#7 hop tokens are random per hop', () => {
  const rnd = (n: number) => Uint8Array.from({ length: n }, () => Math.floor(Math.random() * 256))
  assert.match(hopToken(rnd), /^[0-9a-f]{16}$/)
  assert.notEqual(hopToken(rnd), hopToken(rnd))
})

// ---- #8 offline honesty: per-envelope cap, double-signed detection
import { OFFLINE_CAP_USD, doubleSigned } from '../shared/gift'

test('#8 packets reusing one durable nonce with different signatures are all flagged', () => {
  const bad = doubleSigned([
    { id: 'sigA', nonceAccount: 'N1', nonceValue: 'h1' },
    { id: 'sigB', nonceAccount: 'N1', nonceValue: 'h1' }, // same nonce, second signature
    { id: 'sigC', nonceAccount: 'N1', nonceValue: 'h2' }, // next nonce value: fine
    { id: 'sigA', nonceAccount: 'N1', nonceValue: 'h1' }, // the same packet seen twice is not a double-sign
    { id: 'sigD', nonceAccount: null, nonceValue: 'h1' },
  ])
  assert.deepEqual([...bad].sort(), ['sigA', 'sigB'])
  assert.equal(doubleSigned([{ id: 'x', nonceAccount: 'N', nonceValue: 'v' }, { id: 'x', nonceAccount: 'N', nonceValue: 'v' }]).size, 0)
  assert.equal(OFFLINE_CAP_USD, 50)
})

// ---- #9 time sanity, frame size cap, relay store cap
import { MAX_FRAME_BYTES, MAX_RELAY_PACKETS, frameTooBig, relayEvictions, utf8Length } from '../shared/peers'

test('#9 frames over 8 KB are dropped (counted in UTF-8 bytes)', () => {
  assert.equal(frameTooBig('a'.repeat(MAX_FRAME_BYTES)), false)
  assert.equal(frameTooBig('a'.repeat(MAX_FRAME_BYTES + 1)), true)
  assert.equal(utf8Length('🐯é'), 6)
  assert.equal(frameTooBig('é'.repeat(MAX_FRAME_BYTES / 2 + 1)), true)
})

test('#9 at most 200 relay packets are kept, oldest relays first, own gifts never', () => {
  const recs = [
    ...Array.from({ length: MAX_RELAY_PACKETS + 3 }, (_, i) => ({ id: `r${i}`, role: 'relay', firstSeen: 1000 + i })),
    { id: 'mine', role: 'giver', firstSeen: 1 },
    { id: 'gift', role: 'receiver', firstSeen: 2 },
  ]
  assert.deepEqual(relayEvictions(recs), ['r0', 'r1', 'r2'])
  assert.deepEqual(relayEvictions(recs.slice(0, 10)), [])
})
