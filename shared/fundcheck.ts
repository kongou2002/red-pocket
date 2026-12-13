// The devnet "Get test money" transaction comes from our API, already signed by the venue. The wallet must never sign
// it blind: this checks it can only GIVE to the wallet. Pure (unit-tested in test/security.test.ts).
import { VersionedTransaction } from '@solana/web3.js'
import { FAUCET_PROGRAM_ID, VENUE_PUBKEY, type Cluster } from './tokens'

const SYSTEM = '11111111111111111111111111111111'
const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
const ATA = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'
const MEMO = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'
const COMPUTE = 'ComputeBudget111111111111111111111111111111'

export type FundCheck = { ok: true } | { ok: false; error: string }

export function checkFundTx(tx: VersionedTransaction, p: { wallet: string; cluster: Cluster; venue?: string }): FundCheck {
  const venue = p.venue ?? VENUE_PUBKEY
  const bad = (error: string): FundCheck => ({ ok: false, error: `Refused to sign the test-money transaction: ${error}` })
  if (p.cluster !== 'devnet') return bad('test money exists only on devnet')
  const m = tx.message
  if ('addressTableLookups' in m && m.addressTableLookups.length) return bad('address lookup tables are not allowed')
  const keys = m.staticAccountKeys.map((k) => k.toBase58())
  if (keys[0] !== venue) return bad('the Red Pocket venue must pay the fee')
  const signers = keys.slice(0, m.header.numRequiredSignatures)
  if (signers.some((s) => s !== venue && s !== p.wallet)) return bad('unexpected signer')
  for (const ix of m.compiledInstructions) {
    const prog = keys[ix.programIdIndex]
    const acct = (i: number) => keys[ix.accountKeyIndexes[i]]
    const d = ix.data
    switch (prog) {
      case COMPUTE:
        break
      case SYSTEM: {
        const kind = d.length >= 4 ? d[0] | (d[1] << 8) | (d[2] << 16) | (d[3] << 24) : -1
        if (kind !== 2) return bad('only plain SOL transfers are allowed')
        if (acct(0) !== venue) return bad('a SOL transfer must come from the venue, not your wallet')
        break
      }
      case ATA:
        if (!(d.length === 0 || (d.length === 1 && (d[0] === 0 || d[0] === 1)))) return bad('unexpected token-account instruction')
        if (acct(0) !== venue && acct(0) !== p.wallet) return bad('unexpected token-account payer')
        break
      case TOKEN:
        if (!(d[0] === 7 || d[0] === 14)) return bad('only minting test tokens to you is allowed')
        if (acct(2) === p.wallet) return bad('your wallet cannot be a mint authority here')
        break
      case FAUCET_PROGRAM_ID:
        if (!(d.length === 1 && d[0] === 5)) return bad('unexpected faucet instruction')
        break
      case MEMO:
        if (!new TextDecoder().decode(d).startsWith('redpocket:')) return bad('unexpected memo')
        break
      default:
        return bad(`program ${prog.slice(0, 8)}… is not allowed`)
    }
  }
  return { ok: true }
}
