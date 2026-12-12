// One-off: creates the devnet "mirror" mints (venue is mint authority) for each giftable token.
// Mirror tokens are devnet test tokens; their value is quoted from the real mainnet token on CoinGecko.
import { Keypair, SystemProgram, Transaction, sendAndConfirmTransaction } from '@solana/web3.js'
import { MINT_SIZE, TOKEN_PROGRAM_ID, createInitializeMint2Instruction } from '@solana/spl-token'
import { connection, venue } from '../server/solana.mjs'
import { GIFT_TOKENS } from '../shared/tokens.js'

const v = venue()
const rent = await connection.getMinimumBalanceForRentExemption(MINT_SIZE)
for (const t of GIFT_TOKENS.filter((t) => t.kind === 'spl' && !t.devnetMint)) {
  const mint = Keypair.generate()
  const tx = new Transaction().add(
    SystemProgram.createAccount({
      fromPubkey: v.publicKey,
      newAccountPubkey: mint.publicKey,
      lamports: rent,
      space: MINT_SIZE,
      programId: TOKEN_PROGRAM_ID,
    }),
    createInitializeMint2Instruction(mint.publicKey, t.decimals, v.publicKey, null),
  )
  const sig = await sendAndConfirmTransaction(connection, tx, [v, mint])
  console.log(`${t.symbol} devnetMint ${mint.publicKey.toBase58()} (tx ${sig})`)
}
