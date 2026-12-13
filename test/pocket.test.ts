import test from 'node:test'
import assert from 'node:assert/strict'
import { commitOf, endMemo, parsePayoutMsg, payoutMsg, pickIndex, replayDraw, setupMemo, splitShares } from '../shared/pocket'

const seed = '00112233445566778899aabbccddeeff'

test('shares sum to the total exactly, every share is positive', () => {
  for (const split of ['lucky', 'equal'] as const) {
    for (const n of [1, 2, 5, 6]) {
      const s = splitShares(1_587_302_00000n, n, split, seed)
      assert.equal(s.length, n)
      assert.equal(s.reduce((a, b) => a + b, 0n), 1_587_302_00000n)
      assert.ok(s.every((x) => x > 0n))
    }
  }
  assert.deepEqual(splitShares(10n, 3, 'equal', seed), [4n, 3n, 3n])
})

test('lucky split is fixed by the seed and different seeds give different splits', () => {
  assert.deepEqual(splitShares(1_000_000n, 5, 'lucky', seed), splitShares(1_000_000n, 5, 'lucky', seed))
  assert.notDeepEqual(splitShares(1_000_000n, 5, 'lucky', seed), splitShares(1_000_000n, 5, 'lucky', 'ff'.repeat(16)))
  const s = splitShares(1_000_000n, 5, 'lucky', seed)
  const max = s.reduce((a, b) => (b > a ? b : a))
  const min = s.reduce((a, b) => (b < a ? b : a))
  assert.ok(max <= min * 6n, 'luckiest share stays within ~5x the smallest')
})

test('the draw replays from the revealed seed and the joiners entropy', () => {
  const ent = ['a1b2c3d4', '00000000', 'ffffffff']
  const got = replayDraw(1_000_000n, 5, 'lucky', seed, ent)
  assert.deepEqual(got, replayDraw(1_000_000n, 5, 'lucky', seed, ent))
  const all = splitShares(1_000_000n, 5, 'lucky', seed)
  for (const g of got) assert.ok(all.includes(g))
  // joiner entropy changes which share comes out
  const picks = new Set(['00000000', '11111111', '22222222', '33333333', '44444444', '55555555'].map((e) => pickIndex(seed, e, 0, 5)))
  assert.ok(picks.size > 1)
})

test('commit and memos', () => {
  assert.match(commitOf(seed), /^[0-9a-f]{32}$/)
  assert.notEqual(commitOf(seed), commitOf('ff'.repeat(16)))
  assert.equal(setupMemo({ n: 5, split: 'lucky', commit: commitOf(seed) }), `redpocket:pocket v1 n=5 split=lucky commit=${commitOf(seed)}`)
  assert.equal(endMemo(seed), `redpocket:pocket-end v1 seed=${seed}`)
  const msg = payoutMsg(2, 5, 'a1b2c3d4')
  assert.ok(msg.length <= 60)
  assert.deepEqual(parsePayoutMsg(msg), { k: 2, n: 5, entropy: 'a1b2c3d4' })
  assert.equal(parsePayoutMsg('Happy New Year'), null)
})

import { Keypair } from '@solana/web3.js'
import { buildGiftTx, giftMemo, inspectGiftTx, paysOwner } from '../shared/gift'
import { buildPocketEndTx, buildPocketSetupTx, pocketLamports } from '../shared/pocket-tx'
import { TEST_BONK_MINT } from '../shared/tokens'

const pk = () => Keypair.generate().publicKey.toBase58()

test('setup fits in one transaction for the largest pocket (6 people, SPL coin), host is the only signer', () => {
  const host = Keypair.generate()
  const tx = buildPocketSetupTx({
    host: host.publicKey.toBase58(),
    pocket: pk(),
    mint: TEST_BONK_MINT,
    decimals: 5,
    totalRaw: 158_730_200_000n,
    n: 6,
    nonces: Array.from({ length: 6 }, pk),
    memo: setupMemo({ n: 6, split: 'lucky', commit: commitOf(seed) }),
    blockhash: pk(),
  })
  tx.sign([host])
  assert.ok(tx.serialize().length <= 1232, `size ${tx.serialize().length}`)
  assert.equal(tx.message.header.numRequiredSignatures, 1)
  assert.ok(pocketLamports({ n: 6, native: false, totalRaw: 0n }) > 6n * 2_039_280n)
})

test('a payout is an ordinary gift signed by the pocket key alone (no wallet prompt)', () => {
  const pocket = Keypair.generate()
  const joiner = pk()
  const tx = buildGiftTx({
    from: pocket.publicKey.toBase58(),
    to: joiner,
    mint: TEST_BONK_MINT,
    decimals: 5,
    amountRaw: 26_528_900_000n,
    nonceAccount: pk(),
    nonceValue: pk(),
    memo: giftMemo({ usd: 0.5, rate: 0.00000189, snap: 'a'.repeat(32), msg: payoutMsg(1, 5, 'a1b2c3d4') }),
  })
  tx.sign([pocket])
  const info = inspectGiftTx(Buffer.from(tx.serialize()).toString('base64'))
  assert.equal(info.ok, true, info.errors.join())
  assert.equal(info.payer, pocket.publicKey.toBase58())
  assert.equal(paysOwner(info.transfer, joiner), true)
  assert.deepEqual(parsePayoutMsg(info.memo?.msg), { k: 1, n: 5, entropy: 'a1b2c3d4' })
})

test('end returns the rest to the host and reveals the seed', () => {
  const pocket = Keypair.generate()
  const tx = buildPocketEndTx({
    host: pk(),
    pocket: pocket.publicKey.toBase58(),
    mint: TEST_BONK_MINT,
    decimals: 5,
    refundRaw: 1000n,
    closeTokenAccount: true,
    freeNonces: Array.from({ length: 6 }, () => ({ address: pk(), lamports: 1_447_680 })),
    refundLamports: 5_000_000n,
    memo: endMemo(seed),
    blockhash: pk(),
  })
  tx.sign([pocket])
  assert.ok(tx.serialize().length <= 1232)
  assert.equal(tx.message.header.numRequiredSignatures, 1)
})
