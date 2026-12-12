// Headless end-to-end run of the Red Pocket protocol on devnet (no phone), using the same shared code as
// the app. Keypairs stand in for MWA wallets. Requires the Go API running (npm run api).
//   npm run e2e -- [apiUrl]
import fs from 'node:fs'
import { Connection, Keypair, PublicKey, VersionedTransaction } from '@solana/web3.js'
import { getAssociatedTokenAddressSync } from '@solana/spl-token'
import { buildGiftTx, giftMemo, giftValue, makePacket, paysOwner, snapshotHash, verifyPacket } from '../shared/gift'
import { verifyPassport } from '../shared/passport'
import { checkEnvelope } from '../shared/policy'

const PROXY = process.argv[2] ?? 'http://localhost:8790'
const connection = new Connection('https://api.devnet.solana.com', 'confirmed')
const out: any = { startedAt: new Date().toISOString(), backend: 'Go (backend/cmd/redpocket-api)', proxy: PROXY, steps: [] }
const big = (_k: string, v: unknown) => (typeof v === 'bigint' ? v.toString() : v)
const step = (name: string, data: unknown) => {
  out.steps.push({ name, ...JSON.parse(JSON.stringify(data, big)) })
  console.log(`- ${name}`, JSON.stringify(data, big))
}
const j = async (path: string, body?: unknown): Promise<any> => {
  const res = await fetch(PROXY + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {})
  const data = await res.json()
  if (!res.ok) throw new Error(`${path}: ${data.error}`)
  return data
}
async function waitConfirmed(sig: string) {
  for (let i = 0; i < 40; i++) {
    const st = (await connection.getSignatureStatuses([sig], { searchTransactionHistory: true })).value[0]
    if (st?.confirmationStatus === 'confirmed' || st?.confirmationStatus === 'finalized') return st
    await new Promise((r) => setTimeout(r, 1000))
  }
  throw new Error(`not confirmed: ${sig}`)
}
async function rejected(label: string, raw: Uint8Array) {
  try {
    const sig = await connection.sendRawTransaction(raw)
    step(label, { rejected: false, signature: sig })
  } catch (e: any) {
    const logs = e?.logs ?? (typeof e?.getLogs === 'function' ? await e.getLogs(connection).catch(() => []) : [])
    const msg = String(e?.transactionMessage ?? e?.message ?? e).split('\n')[0]
    step(label, { rejected: true, error: msg.slice(0, 160), logs: (logs ?? []).slice(-3) })
  }
}

async function main() {
  const giver = Keypair.generate()
  const receiver = Keypair.generate()
  step('wallets', { giver: giver.publicKey.toBase58(), receiver: receiver.publicKey.toBase58() })

  // 1. ONLINE setup: durable nonces (authority = giver) + setup tx the wallet signs (faucet + SOL grant).
  const setup = await j('/api/setup', { wallet: giver.publicKey.toBase58(), nonces: 2 })
  const setupTx = VersionedTransaction.deserialize(Buffer.from(setup.setupTx, 'base64'))
  setupTx.sign([giver]) // the app does this with MWA signTransactions
  const setupSig = await connection.sendRawTransaction(setupTx.serialize())
  await waitConfirmed(setupSig)
  step('setup', { nonceAccounts: setup.nonceAccounts, nonceSignature: setup.nonceSignature, setupSignature: setupSig, solGrant: setup.solGrant })

  const passportSigned = setup.passport
  const passport = verifyPassport(passportSigned).passport!
  const nonces: any[] = await Promise.all(setup.nonceAccounts.map((a: string) => connection.getNonce(new PublicKey(a))))
  step('offline kit', { passportFetchedAt: passport.fetchedAt, nonceValues: nonces.map((n) => n.nonce) })

  // 2. OFFLINE giver: price with the snapshot, run the exit check, build and sign two envelopes.
  const now = Math.floor(Date.now() / 1000)
  function envelope(symbol: string, usd: number, nonceIdx: number, msg: string): any {
    const entry: any = passport.tokens.find((t) => t.symbol === symbol)
    const amount = usd / entry.priceUsd
    const check = checkEnvelope(amount, entry, passport, now)
    step(`policy ${symbol} $${usd}`, {
      ok: check.ok,
      amount,
      capUsd: Math.round(check.capUsd),
      checks: check.checks.map((c) => `${c.pass ? 'PASS' : 'FAIL'} ${c.label}: ${c.detail}`),
    })
    const mini = passportSigned.minis[symbol]
    const memo = giftMemo({ usd, rate: entry.priceUsd, snap: snapshotHash(mini), msg })
    const tx = buildGiftTx({
      from: giver.publicKey.toBase58(),
      to: receiver.publicKey.toBase58(),
      token: entry,
      amountRaw: BigInt(Math.floor(amount * 10 ** entry.decimals)),
      nonceAccount: setup.nonceAccounts[nonceIdx],
      nonceValue: nonces[nonceIdx].nonce,
      memo,
    })
    tx.sign([giver]) // MWA signTransactions (sign only, no send)
    const packet = makePacket({
      signedTx: Buffer.from(tx.serialize()).toString('base64'),
      priceSnapshot: mini,
      from: { name: 'Lan' },
      to: { name: 'Bao', wallet: receiver.publicKey.toBase58() },
      symbol,
    })
    packet.hopPath.push({ peer: 'lan', name: 'Lan', online: false, at: now }, { peer: 'bao', name: 'Bao', online: false, at: now })
    step(`signed offline ${symbol}`, { id: packet.id, memo, packetBytes: JSON.stringify(packet).length })
    return packet
  }
  const solPacket = envelope('SOL', 5, 0, 'Happy Lunar New Year')
  const usdcPacket = envelope('USDC', 10, 1, 'Good fortune')

  // 3. Every hop verifies before forwarding; forged packets are dropped.
  const atBao: any = verifyPacket(solPacket)
  step('hop Bao verifies SOL packet', {
    ok: atBao.ok,
    paysBao: paysOwner(atBao.gift.transfer, receiver.publicKey.toBase58()),
    valueUsd: giftValue(atBao.gift, atBao.snapshot)!.usd,
  })
  const forged: any = { ...solPacket, priceSnapshot: { ...solPacket.priceSnapshot, body: solPacket.priceSnapshot.body.replace('"priceUsd":', '"priceUsd":9') } }
  step('forged snapshot dropped', { ok: verifyPacket(forged).ok, errors: verifyPacket(forged).errors })
  const swapped = { ...solPacket, priceSnapshot: usdcPacket.priceSnapshot }
  step('swapped (validly signed) snapshot dropped', { ok: verifyPacket(swapped).ok, errors: verifyPacket(swapped).errors })

  // 4. Chi is online: attaches a fresher CoinGecko quote (never touches signedTx), submits, confirms.
  console.log('  waiting 61 s so the proxy issues a newer snapshot for the settlement quote…')
  await new Promise((r) => setTimeout(r, 61_000))
  const fresh = await j('/api/passport')
  for (const p of [solPacket, usdcPacket]) {
    const relayed = { ...p, ttl: p.ttl - 1, hopPath: [...p.hopPath, { peer: 'chi', name: 'Chi', online: true, at: Math.floor(Date.now() / 1000) }], latestQuote: fresh.minis[p.meta.symbol] }
    const v: any = verifyPacket(relayed)
    const sig = await connection.sendRawTransaction(Buffer.from(relayed.signedTx, 'base64'))
    const st = await waitConfirmed(sig)
    const atSettle = giftValue(v.gift, v.latest)!
    step(`receipt ${p.meta.symbol}`, {
      signature: sig,
      slot: st.slot,
      status: st.err ? 'failed' : 'confirmed',
      submittedBy: 'Chi',
      route: relayed.hopPath.map((h: any) => h.name).join(' -> ') + ' -> Solana',
      routeBack: [...relayed.hopPath].reverse().map((h: any) => h.name).join(' -> '),
      valueAtTap: { usd: v.gift.memo.usd, rate: v.gift.memo.rateStr, snapshotAt: v.snapshot.fetchedAt },
      valueAtSettlement: { usd: Number(atSettle.usd.toFixed(4)), rate: atSettle.entry.priceUsd, snapshotAt: v.latest.fetchedAt },
    })
  }

  // 5. Replay and nonce reuse are rejected by the chain.
  await rejected('replay of the settled SOL envelope', new Uint8Array(Buffer.from(solPacket.signedTx, 'base64')))
  const reuse = buildGiftTx({
    from: giver.publicKey.toBase58(),
    to: receiver.publicKey.toBase58(),
    token: passport.tokens.find((t) => t.symbol === 'SOL')!,
    amountRaw: 1000n,
    nonceAccount: setup.nonceAccounts[0],
    nonceValue: nonces[0].nonce,
    memo: 'redpocket:v1 nonce-reuse-test',
  })
  reuse.sign([giver])
  await rejected('second gift signed with the already-used nonce value', reuse.serialize())

  const usdcAta = getAssociatedTokenAddressSync(
    new PublicKey(passport.tokens.find((t) => t.symbol === 'USDC')!.devnetMint),
    receiver.publicKey,
  )
  step('receiver balances', {
    SOL: (await connection.getBalance(receiver.publicKey)) / 1e9,
    testUSDC: (await connection.getTokenAccountBalance(usdcAta)).value.uiAmountString,
  })
  out.finishedAt = new Date().toISOString()
  fs.mkdirSync('docs/evidence', { recursive: true })
  fs.writeFileSync('docs/evidence/e2e-devnet.json', JSON.stringify(out, big, 2))
  console.log('wrote docs/evidence/e2e-devnet.json')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
