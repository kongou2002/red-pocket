// Headless end-to-end run of the Red Pocket protocol on devnet (no phone): the same shared code the app
// uses. Keypairs stand in for MWA wallets. Requires the proxy running (npm run server).
//   node scripts/e2e-devnet.mjs [proxyUrl]
import fs from 'node:fs'
import { Connection, Keypair, PublicKey, VersionedTransaction } from '@solana/web3.js'
import { buildGiftTx, giftMemo, giftValue, makePacket, paysOwner, snapshotHash, verifyPacket } from '../shared/gift.js'
import { verifyPassport } from '../shared/passport.js'
import { checkEnvelope } from '../shared/policy.js'

const PROXY = process.argv[2] ?? 'http://localhost:8790'
const connection = new Connection('https://api.devnet.solana.com', 'confirmed')
const out = { startedAt: new Date().toISOString(), steps: [] }
const step = (name, data) => {
  out.steps.push({ name, ...data })
  console.log(`- ${name}`, JSON.stringify(data, (k, v) => (typeof v === 'bigint' ? v.toString() : v)))
}
const j = async (path, body) => {
  const res = await fetch(PROXY + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {})
  const data = await res.json()
  if (!res.ok) throw new Error(`${path}: ${data.error}`)
  return data
}

const giver = Keypair.generate()
const receiver = Keypair.generate()
step('wallets', { giver: giver.publicKey.toBase58(), receiver: receiver.publicKey.toBase58() })

// 1. Online setup: durable nonces (authority = giver), mirror tokens, signed setup tx (faucet + fee grant).
const setup = await j('/api/setup', { wallet: giver.publicKey.toBase58(), nonces: 2 })
const setupTx = VersionedTransaction.deserialize(Buffer.from(setup.setupTx, 'base64'))
setupTx.sign([giver]) // in the app this is MWA signTransactions
const setupSig = await connection.sendRawTransaction(setupTx.serialize())
await connection.confirmTransaction({ signature: setupSig, blockhash: setupTx.message.recentBlockhash, lastValidBlockHeight: setup.lastValidBlockHeight }, 'confirmed')
step('setup', { nonceAccounts: setup.nonceAccounts, nonceSignature: setup.nonceSignature, mirrorSignature: setup.mirrorSignature, setupSignature: setupSig })

// 2. Snapshot the price passport and the nonce value while online.
const passportSigned = setup.passport
const passport = verifyPassport(passportSigned).passport
const nonceAccount = setup.nonceAccounts[0]
const nonceInfo = await connection.getNonce(new PublicKey(nonceAccount))
step('offline kit', { passportFetchedAt: passport.fetchedAt, nonceAccount, nonceValue: nonceInfo.nonce })

// 3. OFFLINE from here for the giver: choose a token, check giftability, build + sign.
const now = Math.floor(Date.now() / 1000)
const vnd = 200_000
const moe = passport.tokens.find((t) => t.symbol === 'MOE')
const moeCheck = checkEnvelope((vnd / passport.fx.vnd) / moe.priceUsd, moe, passport, now)
step('policy MOE', { ok: moeCheck.ok, checks: moeCheck.checks.map((c) => `${c.pass ? 'PASS' : 'FAIL'} ${c.label}: ${c.detail}`) })
const skr = passport.tokens.find((t) => t.symbol === 'SKR')
const amount = vnd / passport.fx.vnd / skr.priceUsd
const skrCheck = checkEnvelope(amount, skr, passport, now)
step('policy SKR', { ok: skrCheck.ok, amount, capTokens: skrCheck.capTokens, checks: skrCheck.checks.map((c) => `${c.pass ? 'PASS' : 'FAIL'} ${c.label}: ${c.detail}`) })
const amountRaw = BigInt(Math.floor(amount * 10 ** skr.decimals))
const memo = giftMemo({ vnd, usdcVnd: passport.fx.vnd, snap: snapshotHash(passportSigned), msg: 'Chuc mung nam moi' })
const giftTx = buildGiftTx({ from: giver.publicKey.toBase58(), to: receiver.publicKey.toBase58(), token: skr, amountRaw, nonceAccount, nonceValue: nonceInfo.nonce, memo })
giftTx.sign([giver])
const packet = makePacket({ signedTx: Buffer.from(giftTx.serialize()).toString('base64'), priceSnapshot: passportSigned, from: { name: 'Giver' }, to: { name: 'Bao', wallet: receiver.publicKey.toBase58() }, symbol: 'SKR' })
packet.hopPath.push({ name: 'Giver', online: false }, { name: 'Bao', online: false })
step('signed offline', { id: packet.id, memo, packetBytes: JSON.stringify(packet).length })

// 4. Hops verify before forwarding. Bao (receiver) -> Chi (online relay).
const atBao = verifyPacket(packet)
step('hop Bao verifies', { ok: atBao.ok, paysBao: paysOwner(atBao.gift.transfer, receiver.publicKey.toBase58()), valueVnd: Math.round(giftValue(atBao.gift, atBao.snapshot).fiat.vnd), valueKrw: Math.round(giftValue(atBao.gift, atBao.snapshot).fiat.krw) })
const forged = { ...packet, priceSnapshot: { ...packet.priceSnapshot, body: packet.priceSnapshot.body.replace('"vnd":', '"vnd":1') } }
step('forged packet dropped', { ok: verifyPacket(forged).ok, errors: verifyPacket(forged).errors })
const relayed = { ...packet, ttl: packet.ttl - 1, hopPath: [...packet.hopPath, { name: 'Chi', online: true }] }

// 5. Chi is online: refresh latestQuote (never touches signedTx), submit, confirm.
await new Promise((r) => setTimeout(r, 61_000)) // let the proxy's 60 s passport cache roll over
relayed.latestQuote = await j('/api/passport')
const atChi = verifyPacket(relayed)
const sig = await connection.sendRawTransaction(Buffer.from(relayed.signedTx, 'base64'))
let status
for (let i = 0; i < 30; i++) {
  status = (await connection.getSignatureStatuses([sig])).value[0]
  if (status?.confirmationStatus === 'confirmed' || status?.confirmationStatus === 'finalized') break
  await new Promise((r) => setTimeout(r, 1000))
}
const receipt = {
  t: 'receipt', id: relayed.id, signature: sig, slot: status?.slot, status: status?.err ? 'failed' : 'confirmed',
  route: relayed.hopPath.map((h) => h.name),
  valueAtTap: { vnd: atChi.gift.memo.vnd, rate: atChi.gift.memo.rate, fetchedAt: atChi.snapshot.fetchedAt },
  valueAtSettlement: { vnd: Math.round(giftValue(atChi.gift, atChi.latest).fiat.vnd), fetchedAt: atChi.latest.fetchedAt },
}
step('submitted by Chi', receipt)
step('receipt route back', { path: [...receipt.route].reverse().join(' <- ') })

// 6. Replay and nonce reuse are rejected by the chain.
try {
  await connection.sendRawTransaction(Buffer.from(relayed.signedTx, 'base64'))
  step('replay', { rejected: false })
} catch (e) {
  step('replay', { rejected: true, error: String(e.message).split('\n')[0].slice(0, 140) })
}
const second = buildGiftTx({ from: giver.publicKey.toBase58(), to: receiver.publicKey.toBase58(), token: skr, amountRaw: 1n, nonceAccount, nonceValue: nonceInfo.nonce, memo })
second.sign([giver])
try {
  await connection.sendRawTransaction(second.serialize())
  step('nonce reuse', { rejected: false })
} catch (e) {
  step('nonce reuse', { rejected: true, error: String(e.message).split('\n')[0].slice(0, 140) })
}
const bal = await connection.getTokenAccountBalance(
  (await import('@solana/spl-token')).getAssociatedTokenAddressSync(new PublicKey(skr.devnetMint), receiver.publicKey),
)
step('receiver balance', { SKR: bal.value.uiAmountString })
out.finishedAt = new Date().toISOString()
fs.mkdirSync('docs/evidence', { recursive: true })
fs.writeFileSync('docs/evidence/e2e-devnet.json', JSON.stringify(out, (k, v) => (typeof v === 'bigint' ? v.toString() : v), 2))
console.log('wrote docs/evidence/e2e-devnet.json')
