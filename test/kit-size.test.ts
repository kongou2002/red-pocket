import test from 'node:test'
import assert from 'node:assert/strict'
import { Keypair } from '@solana/web3.js'
import { buildNonceSetupTx, nonceSeeds } from '../shared/nonce'

test('an offline kit of up to 5 envelopes (KIT_MAX) fits in one transaction', () => {
  const w = Keypair.generate()
  const tx = buildNonceSetupTx({ wallet: w.publicKey.toBase58(), seeds: nonceSeeds(w.publicKey.toBase58(), 5, 'abcdef12'), rentLamports: 1_447_680, blockhash: Keypair.generate().publicKey.toBase58() })
  tx.sign([w])
  assert.ok(tx.serialize().length <= 1232, `size ${tx.serialize().length}`)
})
