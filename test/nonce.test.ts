// Non-custodial nonce kit: wallet-only signatures, seed-derived addresses, rent shown up front, close refunds.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Keypair, PublicKey, SystemProgram, VersionedTransaction } from '@solana/web3.js'
import { buildNonceCloseTx, buildNonceSetupTx, nonceSeeds, setupCost, NONCE_RENT_LAMPORTS_FALLBACK } from '../shared/nonce'

const wallet = Keypair.generate()
const blockhash = Keypair.generate().publicKey.toBase58()

test('setup tx: the wallet is fee payer and the only signer; accounts derive from wallet + seed', async () => {
  const seeds = nonceSeeds(wallet.publicKey.toBase58(), 3, 'abc123')
  assert.equal(new Set(seeds.map((s) => s.address)).size, 3)
  for (const s of seeds) {
    assert.ok(s.seed.length <= 32)
    assert.equal((await PublicKey.createWithSeed(wallet.publicKey, s.seed, SystemProgram.programId)).toBase58(), s.address)
  }
  const tx = buildNonceSetupTx({ wallet: wallet.publicKey.toBase58(), seeds, rentLamports: NONCE_RENT_LAMPORTS_FALLBACK, blockhash })
  assert.equal(tx.message.header.numRequiredSignatures, 1)
  assert.equal(tx.message.staticAccountKeys[0].toBase58(), wallet.publicKey.toBase58())
  assert.equal(tx.message.compiledInstructions.length, 3 * 2 + 1) // create+init per nonce, plus memo
  tx.sign([wallet])
  assert.ok(tx.serialize().length <= 1232)
  VersionedTransaction.deserialize(tx.serialize())
})

test('setup cost: rent is refundable, fee is one signature', () => {
  const c = setupCost(3, 1_447_680)
  assert.equal(c.rentLamports, 4_343_040)
  assert.equal(c.refundableLamports, 4_343_040)
  assert.equal(c.totalLamports, 4_348_040)
})

test('close tx: withdraws each nonce account to the wallet, wallet-only signature', () => {
  const seeds = nonceSeeds(wallet.publicKey.toBase58(), 2, 'zz')
  const tx = buildNonceCloseTx({ wallet: wallet.publicKey.toBase58(), accounts: seeds.map((s) => ({ address: s.address, lamports: 1_447_680 })), blockhash })
  assert.equal(tx.message.header.numRequiredSignatures, 1)
  // SystemInstruction::WithdrawNonceAccount = 5
  const withdraws = tx.message.compiledInstructions.filter((ix) => ix.data[0] === 5 && ix.data.length === 12)
  assert.equal(withdraws.length, 2)
})
