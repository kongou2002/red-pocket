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
