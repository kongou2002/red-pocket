// Headless end-to-end run of the Red Pocket protocol on devnet (no phone), using the same shared code as
// the app. Keypairs stand in for MWA wallets. Requires the Go API running (npm run api).
// Every Solana call goes through the API's RPC proxy (/api/rpc/devnet), the same path the app uses on mainnet,
// so the relay's validation (memo prefix, program allowlist, size cap) is exercised for every transaction.
//   npm run e2e -- [apiUrl]
import fs from 'node:fs'
import { Connection, Keypair, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction } from '@solana/web3.js'
import { getAssociatedTokenAddressSync } from '@solana/spl-token'
import { buildGiftTx, giftMemo, giftValue, makePacket, paysOwner, snapshotHash, verifyPacket } from '../shared/gift'
import { verifyPassport } from '../shared/passport'
import { checkEnvelope } from '../shared/policy'
import { buildNonceCloseTx, buildNonceSetupTx, NONCE_ACCOUNT_LENGTH, nonceSeeds } from '../shared/nonce'

const PROXY = process.argv[2] ?? 'http://localhost:8790'
const RPC = `${PROXY}/api/rpc/devnet`
const connection = new Connection(RPC, 'confirmed')
const out: any = { startedAt: new Date().toISOString(), cluster: 'devnet', backend: 'Go (backend/cmd/redpocket-api)', proxy: PROXY, rpc: 'API proxy /api/rpc/devnet', steps: [] }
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

async function rpcRaw(cluster: string, body: unknown) {
  const res = await fetch(`${PROXY}/api/rpc/${cluster}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return { status: res.status, body: (await res.json()) as any }
}

async function main() {
  const giver = Keypair.generate()
  const receiver = Keypair.generate()
  const g = giver.publicKey.toBase58()
  step('wallets', { giver: g, receiver: receiver.publicKey.toBase58() })
  step('api health', await j('/api/health'))

  // 0. Devnet only: test SOL + test USDC from the API's devnet faucet (the wallet co-signs). No equivalent on mainnet.
  const fund = await j('/api/devnet/fund', { wallet: g })
  const fundTx = VersionedTransaction.deserialize(Buffer.from(fund.tx, 'base64'))
  fundTx.sign([giver])
  const fundSig = await connection.sendRawTransaction(fundTx.serialize())
  await waitConfirmed(fundSig)
  step('devnet test funds (faucet)', { signature: fundSig, solGrant: fund.solGrant })

  // 1. ONLINE, NON-CUSTODIAL kit: the giver's wallet creates and pays for its own durable nonces (one signature).
  const before = await connection.getBalance(giver.publicKey)
  const rent = await connection.getMinimumBalanceForRentExemption(NONCE_ACCOUNT_LENGTH)
  const seeds = nonceSeeds(g, 2, Math.random().toString(36).slice(2, 8))
  const kitBh = await connection.getLatestBlockhash('confirmed')
  const kitTx = buildNonceSetupTx({ wallet: g, seeds, rentLamports: rent, blockhash: kitBh.blockhash })
  kitTx.sign([giver]) // the app does this with MWA signTransactions
  const kitSig = await connection.sendRawTransaction(kitTx.serialize())
  await waitConfirmed(kitSig)
  const after = await connection.getBalance(giver.publicKey)
  const nonceAccounts = seeds.map((s) => s.address)
  step('wallet-paid nonce kit', {
    signature: kitSig,
    signers: kitTx.message.header.numRequiredSignatures,
    feePayer: kitTx.message.staticAccountKeys[0].toBase58(),
    nonceAccounts,
    rentEachLamports: rent,
    walletDebitLamports: before - after,
    expectedDebitLamports: rent * 2 + 5000,
  })

  const passportSigned = await j('/api/passport')
  const passport = verifyPassport(passportSigned).passport!
  const nonces: any[] = await Promise.all(nonceAccounts.map((a: string) => connection.getNonce(new PublicKey(a))))
  step('offline kit', { passportFetchedAt: passport.fetchedAt, nonceAuthority: nonces.map((n) => n.authorizedPubkey.toBase58()), nonceValues: nonces.map((n) => n.nonce) })

  // Relay guard: the API refuses anything that is not a Red Pocket transaction or an allow-listed read.
  const plainBh = await connection.getLatestBlockhash('confirmed')
  const plain = new VersionedTransaction(
    new TransactionMessage({
      payerKey: giver.publicKey,
      recentBlockhash: plainBh.blockhash,
      instructions: [SystemProgram.transfer({ fromPubkey: giver.publicKey, toPubkey: receiver.publicKey, lamports: 1000 })],
    }).compileToLegacyMessage(),
  )
  plain.sign([giver])
  const refusedTx = await rpcRaw('devnet', { jsonrpc: '2.0', id: 1, method: 'sendTransaction', params: [Buffer.from(plain.serialize()).toString('base64'), { encoding: 'base64' }] })
  const refusedMethod = await rpcRaw('devnet', { jsonrpc: '2.0', id: 1, method: 'requestAirdrop', params: [g, 1e9] })
  const mainnet = await rpcRaw('mainnet-beta', { jsonrpc: '2.0', id: 1, method: 'getHealth' })
  step('relay guard', {
    plainTransferWithoutMemo: { http: refusedTx.status, error: refusedTx.body.error?.message },
    requestAirdrop: { http: refusedMethod.status, error: refusedMethod.body.error?.message },
    mainnetOnThisLocalApi: { http: mainnet.status, note: mainnet.body.error?.message ?? 'enabled' },
  })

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
      mint: entry.devnetMint,
      decimals: entry.decimals,
      amountRaw: BigInt(Math.floor(amount * 10 ** entry.decimals)),
      nonceAccount: nonceAccounts[nonceIdx],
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
      cluster: 'devnet',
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
    mint: 'native',
    decimals: 9,
    amountRaw: 1000n,
    nonceAccount: nonceAccounts[0],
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

  // 6. Reclaim rent: close both nonce accounts; every lamport goes back to the giver's wallet.
  const infos = await connection.getMultipleAccountsInfo(nonceAccounts.map((a) => new PublicKey(a)))
  const accounts = nonceAccounts.map((address, i) => ({ address, lamports: infos[i]!.lamports }))
  const preClose = await connection.getBalance(giver.publicKey)
  const closeBh = await connection.getLatestBlockhash('confirmed')
  const closeTx = buildNonceCloseTx({ wallet: g, accounts, blockhash: closeBh.blockhash })
  closeTx.sign([giver])
  const closeSig = await connection.sendRawTransaction(closeTx.serialize())
  await waitConfirmed(closeSig)
  const postClose = await connection.getBalance(giver.publicKey)
  const gone = await connection.getMultipleAccountsInfo(nonceAccounts.map((a) => new PublicKey(a)))
  step('close nonce accounts (reclaim rent)', {
    signature: closeSig,
    refundedLamports: accounts.reduce((a, b) => a + b.lamports, 0),
    walletDeltaLamports: postClose - preClose,
    accountsClosed: gone.every((x) => x === null),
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
