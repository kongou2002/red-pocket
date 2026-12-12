// Devnet helpers for the venue: offline-readiness setup (durable nonces, gas, test tokens).
// The venue never touches gifts themselves: gifts are signed by the giver's wallet and relayed peer to peer.
import fs from 'node:fs'
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  NONCE_ACCOUNT_LENGTH,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js'
import {
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createMintToCheckedInstruction,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token'
import { FAUCET_PROGRAM_ID, RPC_URL, TEST_USDC_MINT, VENUE_KEYPAIR } from './config.mjs'

export const connection = new Connection(RPC_URL, 'confirmed')
export const MEMO_PROGRAM_ID = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr')
export const USDC_MINT = new PublicKey(TEST_USDC_MINT)
const FAUCET = new PublicKey(FAUCET_PROGRAM_ID)

export function loadKeypair(file) {
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(file, 'utf8'))))
}
let venueCache
export function venue() {
  return (venueCache ??= loadKeypair(VENUE_KEYPAIR))
}

export function ata(owner, mint) {
  return getAssociatedTokenAddressSync(new PublicKey(mint), new PublicKey(owner), true)
}

export function memo(text, signers = []) {
  return new TransactionInstruction({
    programId: MEMO_PROGRAM_ID,
    keys: signers.map((pubkey) => ({ pubkey, isSigner: true, isWritable: false })),
    data: Buffer.from(text, 'utf8'),
  })
}

/** Venue-paid v0-compatible legacy transaction, signed by the venue (+ extra signers). */
async function compile(instructions, extraSigners = []) {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed')
  const message = new TransactionMessage({
    payerKey: venue().publicKey,
    recentBlockhash: blockhash,
    instructions: [ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 5_000 }), ...instructions],
  }).compileToLegacyMessage()
  const tx = new VersionedTransaction(message)
  tx.sign([venue(), ...extraSigners])
  return { tx, base64: Buffer.from(tx.serialize()).toString('base64'), blockhash, lastValidBlockHeight }
}

async function sendAndConfirm(built) {
  const signature = await connection.sendRawTransaction(built.tx.serialize(), { maxRetries: 5 })
  const res = await connection.confirmTransaction(
    { signature, blockhash: built.blockhash, lastValidBlockHeight: built.lastValidBlockHeight },
    'confirmed',
  )
  if (res.value.err) throw new Error(`Transaction ${signature} failed: ${JSON.stringify(res.value.err)}`)
  return signature
}

/**
 * Creates `count` durable nonce accounts whose authority is the giver's wallet. The venue pays rent.
 * Only the wallet can later advance them, so only the wallet can sign gifts that use them.
 */
export async function createNonceAccounts(wallet, count) {
  const authority = new PublicKey(wallet)
  const rent = await connection.getMinimumBalanceForRentExemption(NONCE_ACCOUNT_LENGTH)
  const keys = Array.from({ length: count }, () => Keypair.generate())
  const ixs = []
  for (const k of keys) {
    const t = SystemProgram.createNonceAccount({
      fromPubkey: venue().publicKey,
      noncePubkey: k.publicKey,
      authorizedPubkey: authority,
      lamports: rent,
    })
    ixs.push(...t.instructions)
  }
  ixs.push(memo('redpocket:nonces'))
  const signature = await sendAndConfirm(await compile(ixs, keys))
  return { signature, accounts: keys.map((k) => k.publicKey.toBase58()) }
}

/** Mints devnet mirror tokens to the wallet (venue is mint authority). */
export async function mintMirrors(wallet, grants) {
  const owner = new PublicKey(wallet)
  const ixs = []
  for (const g of grants) {
    const mint = new PublicKey(g.devnetMint)
    const dest = ata(owner, mint)
    ixs.push(
      createAssociatedTokenAccountIdempotentInstruction(venue().publicKey, dest, owner, mint),
      createMintToCheckedInstruction(mint, dest, venue().publicKey, BigInt(g.raw), g.decimals),
    )
  }
  ixs.push(memo('redpocket:mirror-grant'))
  return sendAndConfirm(await compile(ixs))
}

/**
 * The transaction the giver signs through MWA during setup: the test-USDC faucet (the wallet is the
 * faucet's required signer) plus a small devnet SOL grant for gift fees. The venue pays the fee.
 */
export async function buildSetupTx(wallet, gasLamports) {
  const user = new PublicKey(wallet)
  const dest = ata(user, USDC_MINT)
  const [mintAuthority] = PublicKey.findProgramAddressSync([Buffer.from('mint-authority')], FAUCET)
  return compile([
    SystemProgram.transfer({ fromPubkey: venue().publicKey, toPubkey: user, lamports: gasLamports }),
    createAssociatedTokenAccountIdempotentInstruction(venue().publicKey, dest, user, USDC_MINT),
    new TransactionInstruction({
      programId: FAUCET,
      data: Buffer.from([5]),
      keys: [
        { pubkey: user, isSigner: true, isWritable: false },
        { pubkey: USDC_MINT, isSigner: false, isWritable: true },
        { pubkey: dest, isSigner: false, isWritable: true },
        { pubkey: mintAuthority, isSigner: false, isWritable: false },
        { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      ],
    }),
    memo('redpocket:setup', [user]),
  ])
}

export { Transaction }
