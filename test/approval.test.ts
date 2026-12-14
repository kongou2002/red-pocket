// The in-app wallet's approval screen: summaries and the details decoded from the real transaction. Pure, no network.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Keypair, PublicKey, SystemProgram, Transaction } from '@solana/web3.js'
import { buildGiftTx, giftMemo } from '../shared/gift'
import { buildNonceCloseTx, buildNonceSetupTx, nonceSeeds } from '../shared/nonce'
import {
  APPROVAL_TTL_MS,
  approvalRows,
  approvalTtlMs,
  chipInSummary,
  closeSummary,
  describeTx,
  detailRows,
  feeRow,
  fmtSol,
  fmtUsdSmall,
  fundSummary,
  genericSummary,
  mergeDetails,
  giveSummary,
  kitSummary,
  pocketSummary,
} from '../shared/approval'
import { fmtPrice, fmtQty } from '../shared/format'
import { TEST_BONK_MINT } from '../shared/tokens'

const wallet = Keypair.generate().publicKey.toBase58()
const mia = Keypair.generate().publicKey.toBase58()
const blockhash = Keypair.generate().publicKey.toBase58()
const ctx = { cluster: 'devnet' as const, wallet, walletName: '@0xJames', solUsd: 130 }

const giftTx = () =>
  buildGiftTx({
    from: wallet,
    to: mia,
    mint: TEST_BONK_MINT,
    decimals: 5,
    amountRaw: 157_894_736_842n,
    nonceAccount: Keypair.generate().publicKey.toBase58(),
    nonceValue: blockhash,
    memo: giftMemo({ usd: 3, rate: 0.0000019, snap: 'abcd', msg: 'hi' }),
  })

test('describeTx reads the fee payer and the programs from the transaction itself', () => {
  const d = describeTx(giftTx())
  assert.equal(d.feePayer, wallet)
  assert.equal(d.signatures, 1)
  assert.equal(d.feeLamports, 5000)
  assert.deepEqual(d.programs.map((p) => p.name), ['System', 'Associated token account', 'Token', 'Memo'])
})

test('describeTx lists a program once and flags one it does not know', () => {
  const stranger = Keypair.generate().publicKey
  const tx = new Transaction({ feePayer: new PublicKey(wallet), recentBlockhash: blockhash })
  tx.add(SystemProgram.transfer({ fromPubkey: new PublicKey(wallet), toPubkey: stranger, lamports: 1 }))
  tx.add(SystemProgram.transfer({ fromPubkey: new PublicKey(wallet), toPubkey: stranger, lamports: 2 }))
  tx.add({ programId: stranger, keys: [], data: Buffer.alloc(0) })
  const d = describeTx(tx)
  assert.equal(d.feePayer, wallet)
  assert.equal(d.programs.length, 2)
  assert.equal(d.programs[0].name, 'System')
  assert.match(d.programs[1].name, /^Unknown program /)
})

test('kit and close transactions show only the System program and a memo', () => {
  const seeds = nonceSeeds(wallet, 3, 'tag')
  const kit = describeTx(buildNonceSetupTx({ wallet, seeds, rentLamports: 1_447_680, blockhash }))
  assert.deepEqual(kit.programs.map((p) => p.name), ['System', 'Memo'])
  const close = describeTx(buildNonceCloseTx({ wallet, accounts: seeds.map((s) => ({ address: s.address, lamports: 1_447_680 })), blockhash }))
  assert.equal(close.feePayer, wallet)
})

test('give summary: big dollars, small coins, to, locked price, offline note', () => {
  const s = giveSummary({ usd: 3, symbol: 'BONK', qty: 1_578_947.36, rate: 0.0000019, snapshotAt: 1_797_217_000, toName: '@0xMia', toWallet: mia })
  assert.equal(s.hero, '$3.00')
  assert.equal(s.heroSub, '1.58M BONK')
  assert.equal(s.rows[0].label, 'To')
  assert.equal(s.rows[0].value, '@0xMia')
  assert.equal(s.rows[0].sub, `${mia.slice(0, 4)}…${mia.slice(-4)}`)
  assert.match(s.rows[1].sub!, /^Locked at CoinGecko · snapshot \d\d:\d\d$/)
  assert.match(s.rows[1].value, /^\$0\.0000019 per BONK$/)
  assert.equal(s.note, 'Works offline: settles when any phone is online')
})

test('lucky pocket and chip-in summaries', () => {
  const p = pocketSummary({ usd: 10, symbol: 'USDC', n: 3, split: 'lucky' })
  assert.equal(p.hero, '$10.00')
  assert.equal(p.heroSub, 'in USDC · 3 shares · Lucky split')
  assert.equal(p.note, 'Funds the pocket key on this phone')
  assert.equal(pocketSummary({ usd: 10, symbol: 'BONK', qty: 5_300_000, n: 4, split: 'equal' }).heroSub, '≈ 5.3M BONK · 4 shares · Equal split')
  const c = chipInSummary({ usd: 2, symbol: 'USDC', qty: 2, rate: 1, toName: 'x', toWallet: mia, host: '@0xJames' })
  assert.equal(c.kind, 'chipin')
  assert.equal(c.rows[0].value, "@0xJames's pocket")
})

test('kit, reclaim and test-money summaries', () => {
  const k = kitSummary({ count: 3, rentLamports: 3 * 1_447_680, solUsd: 130 })
  assert.equal(k.hero, '3 envelopes')
  assert.match(k.rows[0].value, /^0\.00434304 SOL ≈ \$0\.56$/)
  assert.equal(kitSummary({ count: 1, rentLamports: 1_447_680 }).hero, '1 envelope')
  const c = closeSummary({ count: 2, refundLamports: 2_895_360, solUsd: 130 })
  assert.equal(c.hero, '0.00289536 SOL')
  assert.equal(fundSummary({ solGrant: 0.1 }).hero, 'Test money')
})

test('the card always carries fee, network and the signing wallet, after the caller rows', () => {
  const s = giveSummary({ usd: 3, symbol: 'BONK', qty: 1_578_947, rate: 0.0000019, toName: '@0xMia', toWallet: mia })
  const rows = approvalRows(s, describeTx(giftTx()), ctx)
  assert.deepEqual(rows.map((r) => r.label), ['To', 'Price', 'Network fee', 'Network', 'Signing as'])
  assert.equal(rows[2].value, '0.000005 SOL · $0.00065')
  assert.equal(rows[3].value, 'Devnet')
  assert.equal(rows[4].value, `@0xJames · ${wallet.slice(0, 4)}…${wallet.slice(-4)}`)
  assert.equal(approvalRows(genericSummary(), describeTx(giftTx()), { ...ctx, cluster: 'mainnet-beta' })[1].value, 'Mainnet')
})

test('a fee paid by someone else (the faucet) is not shown as this wallet paying', () => {
  const d = { feePayer: Keypair.generate().publicKey.toBase58(), signatures: 2, feeLamports: 10_000, durable: false, programs: [] }
  assert.deepEqual(feeRow(d, ctx), { label: 'Network fee', value: 'Paid by the faucet', sub: '0.00001 SOL · $0.0013' })
  const rows = detailRows(d, ctx)
  assert.match(rows[0].value, /^Not this wallet · /)
  assert.match(rows[2].value, /^2 /)
})

test('details say what is on the transaction, whatever the headline says', () => {
  const rows = detailRows(describeTx(giftTx()), ctx)
  assert.equal(rows[0].value, `This wallet · ${wallet.slice(0, 4)}…${wallet.slice(-4)}`)
  assert.equal(rows[1].value, 'System, Associated token account, Token, Memo')
  assert.equal(rows[2].value, '1')
})

test('formatters', () => {
  assert.equal(fmtSol(5000), '0.000005 SOL')
  assert.equal(fmtSol(2_039_280), '0.00203928 SOL')
  assert.equal(fmtUsdSmall(0.00065), '$0.00065')
  assert.equal(fmtUsdSmall(1.5), '$1.50')
  assert.equal(fmtQty(1_578_947), '1.58M')
  assert.equal(fmtPrice(0.0000019), '$0.0000019')
})

test('several transactions in one approval add their fees and list each program once', () => {
  const a = describeTx(giftTx())
  const m = mergeDetails([a, a])
  assert.equal(m.feeLamports, 10_000)
  assert.equal(m.signatures, 2)
  assert.equal(m.programs.length, 4)
  assert.equal(m.feePayer, wallet)
})

test('a durable-nonce gift never expires, a kit on a recent blockhash does (the screen gives up first)', () => {
  const gift = describeTx(giftTx())
  assert.equal(gift.durable, true)
  assert.equal(approvalTtlMs(gift), null)
  const kit = describeTx(buildNonceSetupTx({ wallet, seeds: nonceSeeds(wallet, 1, 't'), rentLamports: 1_447_680, blockhash }))
  assert.equal(kit.durable, false)
  assert.equal(approvalTtlMs(kit), APPROVAL_TTL_MS)
  assert.equal(approvalTtlMs(mergeDetails([gift, kit])), APPROVAL_TTL_MS)
})
