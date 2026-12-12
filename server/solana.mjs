// Devnet transaction builders. The venue key pays fees and holds envelope vaults; wallets sign via MWA.
import fs from 'node:fs'
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js'
import {
  ACCOUNT_SIZE,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createBurnCheckedInstruction,
  createCloseAccountInstruction,
  createInitializeAccount3Instruction,
  createMintToCheckedInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token'
import { ed25519 } from '@noble/curves/ed25519'
import { FAUCET_PROGRAM_ID, RPC_URL, TEST_USDC_DECIMALS, TEST_USDC_MINT, VENUE_KEYPAIR } from './config.mjs'

export const connection = new Connection(RPC_URL, 'confirmed')
export const MEMO_PROGRAM_ID = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr')
export const USDC_MINT = new PublicKey(TEST_USDC_MINT)
const FAUCET = new PublicKey(FAUCET_PROGRAM_ID)

let venueCache
export function venue() {
  if (!venueCache) {
    venueCache = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(VENUE_KEYPAIR, 'utf8'))))
  }
  return venueCache
}

export function ata(owner, mint) {
  return getAssociatedTokenAddressSync(new PublicKey(mint), new PublicKey(owner), true)
}

function memo(text, signers = []) {
  return new TransactionInstruction({
    programId: MEMO_PROGRAM_ID,
    keys: signers.map((pubkey) => ({ pubkey, isSigner: true, isWritable: false })),
    data: Buffer.from(text, 'utf8'),
  })
}

async function compile(instructions, extraSigners = []) {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed')
  const message = new TransactionMessage({
    payerKey: venue().publicKey,
    recentBlockhash: blockhash,
    instructions: [ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 5_000 }), ...instructions],
  }).compileToLegacyMessage()
  const tx = new VersionedTransaction(message)
  tx.sign([venue(), ...extraSigners])
  return {
    tx,
    base64: Buffer.from(tx.serialize()).toString('base64'),
    messageBase64: Buffer.from(tx.message.serialize()).toString('base64'),
    blockhash,
    lastValidBlockHeight,
  }
}

/** Faucet: 1,000 test USDC to the wallet. Venue pays fees and rent; the wallet signs as the faucet user. */
export async function buildFaucetTx(wallet) {
  const user = new PublicKey(wallet)
  const dest = ata(user, USDC_MINT)
  const [mintAuthority] = PublicKey.findProgramAddressSync([Buffer.from('mint-authority')], FAUCET)
  return compile([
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
    memo('redpocket:faucet', [user]),
  ])
}

/**
 * Funding: creates two fresh vault token accounts owned by the venue for this envelope only,
 * moves the sender's test-USDC fallback into one and mints the mirror gift token into the other.
 */
export async function buildFundTx({ id, sender, mirrorMint, mirrorDecimals, tokenRaw, fallbackRaw }) {
  const v = venue()
  const senderPk = new PublicKey(sender)
  const vaultToken = Keypair.generate()
  const vaultUsdc = Keypair.generate()
  const rent = await connection.getMinimumBalanceForRentExemption(ACCOUNT_SIZE)
  const mint = new PublicKey(mirrorMint)
  const ixs = [
    SystemProgram.createAccount({
      fromPubkey: v.publicKey,
      newAccountPubkey: vaultUsdc.publicKey,
      lamports: rent,
      space: ACCOUNT_SIZE,
      programId: TOKEN_PROGRAM_ID,
    }),
    createInitializeAccount3Instruction(vaultUsdc.publicKey, USDC_MINT, v.publicKey),
    createTransferCheckedInstruction(
      ata(senderPk, USDC_MINT),
      USDC_MINT,
      vaultUsdc.publicKey,
      senderPk,
      BigInt(fallbackRaw),
      TEST_USDC_DECIMALS,
    ),
    SystemProgram.createAccount({
      fromPubkey: v.publicKey,
      newAccountPubkey: vaultToken.publicKey,
      lamports: rent,
      space: ACCOUNT_SIZE,
      programId: TOKEN_PROGRAM_ID,
    }),
    createInitializeAccount3Instruction(vaultToken.publicKey, mint, v.publicKey),
    createMintToCheckedInstruction(mint, vaultToken.publicKey, v.publicKey, BigInt(tokenRaw), mirrorDecimals),
    memo(`redpocket:fund:${id}`, [senderPk]),
  ]
  const built = await compile(ixs, [vaultToken, vaultUsdc])
  return { ...built, vaultToken: vaultToken.publicKey.toBase58(), vaultUsdc: vaultUsdc.publicKey.toBase58() }
}

/**
 * Claim permit: a transaction the venue has already signed that pays exactly one gift to `recipient`,
 * returns/burns the other asset, and closes both vaults. The recipient must co-sign (memo signer),
 * so the permit is bound to that wallet; closing the vaults makes the envelope single-use on-chain.
 */
export async function buildClaimTx({ env, recipient, decision, nonce }) {
  const v = venue()
  const to = new PublicKey(recipient)
  const sender = new PublicKey(env.sender)
  const usdcVault = new PublicKey(env.vaultUsdc)
  const tokenVault = new PublicKey(env.vaultToken)
  const mint = new PublicKey(env.mirrorMint)
  const ixs = []
  if (decision === 'preferred') {
    const dest = ata(to, mint)
    const refund = ata(sender, USDC_MINT)
    ixs.push(
      createAssociatedTokenAccountIdempotentInstruction(v.publicKey, dest, to, mint),
      createTransferCheckedInstruction(tokenVault, mint, dest, v.publicKey, BigInt(env.tokenRaw), env.mirrorDecimals),
      createAssociatedTokenAccountIdempotentInstruction(v.publicKey, refund, sender, USDC_MINT),
      createTransferCheckedInstruction(
        usdcVault,
        USDC_MINT,
        refund,
        v.publicKey,
        BigInt(env.fallbackRaw),
        TEST_USDC_DECIMALS,
      ),
    )
  } else if (decision === 'fallback') {
    const dest = ata(to, USDC_MINT)
    ixs.push(
      createAssociatedTokenAccountIdempotentInstruction(v.publicKey, dest, to, USDC_MINT),
      createTransferCheckedInstruction(usdcVault, USDC_MINT, dest, v.publicKey, BigInt(env.fallbackRaw), TEST_USDC_DECIMALS),
      createBurnCheckedInstruction(tokenVault, mint, v.publicKey, BigInt(env.tokenRaw), env.mirrorDecimals),
    )
  } else {
    throw new Error(`cannot build a claim for decision ${decision}`)
  }
  ixs.push(
    createCloseAccountInstruction(tokenVault, v.publicKey, v.publicKey),
    createCloseAccountInstruction(usdcVault, v.publicKey, v.publicKey),
    memo(`redpocket:claim:${env.id}:${decision}:${nonce}`, [to]),
  )
  return compile(ixs)
}

/**
 * Accepts a transaction the wallet signed through MWA. It must carry the exact message we issued
 * and valid signatures for every required signer, then it is submitted and confirmed on devnet.
 */
export async function submitSigned({ signedBase64, expectedMessageBase64, requiredSigner, lastValidBlockHeight }) {
  const tx = VersionedTransaction.deserialize(Buffer.from(signedBase64, 'base64'))
  const msg = Buffer.from(tx.message.serialize())
  if (msg.toString('base64') !== expectedMessageBase64) throw new Error('Signed transaction does not match the issued permit')
  const keys = tx.message.staticAccountKeys
  const need = tx.message.header.numRequiredSignatures
  for (let i = 0; i < need; i++) {
    if (!ed25519.verify(tx.signatures[i], msg, keys[i].toBytes())) {
      throw new Error(`Missing or invalid signature for ${keys[i].toBase58()}`)
    }
  }
  if (!keys.slice(0, need).some((k) => k.toBase58() === requiredSigner)) throw new Error('Wrong wallet signed this permit')
  const signature = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: false, maxRetries: 5 })
  const res = await connection.confirmTransaction(
    { signature, blockhash: tx.message.recentBlockhash, lastValidBlockHeight },
    'confirmed',
  )
  if (res.value.err) throw new Error(`Transaction failed: ${JSON.stringify(res.value.err)}`)
  return signature
}

/** Sends a transaction that is already fully signed by the venue (venue-funded envelopes). */
export async function sendVenueTx(built) {
  const signature = await connection.sendRawTransaction(built.tx.serialize(), { maxRetries: 5 })
  const res = await connection.confirmTransaction(
    { signature, blockhash: built.blockhash, lastValidBlockHeight: built.lastValidBlockHeight },
    'confirmed',
  )
  if (res.value.err) throw new Error(`Transaction failed: ${JSON.stringify(res.value.err)}`)
  return signature
}

/** Signs an offline-verifiable envelope ticket with the venue key (ed25519 over the JSON bytes). */
export function signTicket(payload) {
  const json = Buffer.from(JSON.stringify(payload), 'utf8')
  const sig = ed25519.sign(json, venue().secretKey.slice(0, 32))
  return `${json.toString('base64url')}.${Buffer.from(sig).toString('base64url')}`
}

export async function walletBalances(wallet) {
  const pk = new PublicKey(wallet)
  const [lamports, usdc] = await Promise.all([
    connection.getBalance(pk),
    connection.getTokenAccountBalance(ata(pk, USDC_MINT)).catch(() => null),
  ])
  return { sol: lamports / 1e9, testUsdc: usdc ? Number(usdc.value.uiAmountString) : 0 }
}
