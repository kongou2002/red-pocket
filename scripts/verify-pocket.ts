// Check a lucky pocket's draw from public chain data alone (read-only).
//   npx tsx scripts/verify-pocket.ts <pocket address> [--cluster devnet|mainnet]
//   npx tsx scripts/verify-pocket.ts --recent <mint>      list recent pockets that moved this mint
// It reads the setup memo (commit, n, split), the amount the host put in, each payout (amount + the joiner's
// entropy in its memo) and the end memo (the revealed seed), then checks sha256(seed) matches the commit and that
// replaying the draw gives exactly the amounts that were paid.
import { Connection, PublicKey, type ParsedTransactionWithMeta } from '@solana/web3.js'
import { commitOf, parsePayoutMsg, replayDraw, type Split } from '../shared/pocket'
import { parseGiftMemo } from '../shared/gift'

const args = process.argv.slice(2)
const cluster = args.includes('--cluster') ? args[args.indexOf('--cluster') + 1] : 'devnet'
const url = process.env.SOLANA_RPC_URL ?? (cluster === 'mainnet' ? 'https://api.mainnet-beta.solana.com' : 'https://api.devnet.solana.com')
const conn = new Connection(url, 'confirmed')

const memoOf = (tx: ParsedTransactionWithMeta) => {
  for (const ix of tx.transaction.message.instructions as any[]) if (ix.program === 'spl-memo') return String(ix.parsed)
  return null
}

async function txs(addr: PublicKey) {
  const sigs = await conn.getSignaturesForAddress(addr, { limit: 100 })
  const out: { sig: string; tx: ParsedTransactionWithMeta }[] = []
  for (const s of sigs.reverse()) {
    if (s.err) continue
    const tx = await conn.getParsedTransaction(s.signature, { maxSupportedTransactionVersion: 0 })
    if (tx) out.push({ sig: s.signature, tx })
  }
  return out
}

async function recent(mint: string) {
  const sigs = await conn.getSignaturesForAddress(new PublicKey(mint), { limit: 40 })
  for (const s of sigs) {
    if (!s.memo?.includes('redpocket:pocket')) continue
    const tx = await conn.getParsedTransaction(s.signature, { maxSupportedTransactionVersion: 0 })
    const keys = tx?.transaction.message.accountKeys ?? []
    const payer = keys[0]?.pubkey.toBase58()
    const kind = s.memo.includes('pocket-end') ? 'end' : 'setup'
    // setup: the pocket is the first system-transfer destination; end: the pocket is the fee payer
    const pocket = kind === 'end' ? payer : (tx?.transaction.message.instructions as any[]).find((i) => i.program === 'system' && i.parsed?.type === 'transfer')?.parsed.info.destination
    console.log(`${kind.padEnd(5)} ${s.signature.slice(0, 16)}…  pocket ${pocket}`)
  }
}

async function verify(pocketAddr: string) {
  const pocket = new PublicKey(pocketAddr)
  const all = await txs(pocket)
  let setup: { n: number; split: Split; commit: string; totalRaw: bigint; sig: string } | null = null
  let seed: string | null = null
  let endSig = ''
  const paid: { k: number; entropy: string; amount: bigint; usd: number; sig: string; to: string }[] = []
  for (const { sig, tx } of all) {
    const memo = memoOf(tx)
    if (!memo) continue
    const m = /^redpocket:pocket v1 n=(\d+) split=(lucky|equal) commit=([0-9a-f]{32})$/.exec(memo)
    if (m) {
      const ixs = tx.transaction.message.instructions as any[]
      const tok = ixs.find((i) => i.program === 'spl-token' && i.parsed?.type === 'transferChecked')
      const sol = ixs.find((i) => i.program === 'system' && i.parsed?.type === 'transfer' && i.parsed.info.destination === pocketAddr)
      const totalRaw = tok ? BigInt(tok.parsed.info.tokenAmount.amount) : BigInt(sol?.parsed.info.lamports ?? 0) // SOL pockets: includes fees, see note
      setup = { n: Number(m[1]), split: m[2] as Split, commit: m[3], totalRaw, sig }
      continue
    }
    const e = /^redpocket:pocket-end v1 seed=([0-9a-f]{32})$/.exec(memo)
    if (e) {
      seed = e[1]
      endSig = sig
      continue
    }
    const gift = parseGiftMemo(memo)
    const p = parsePayoutMsg(gift?.msg)
    if (gift && p && tx.transaction.message.accountKeys[0].pubkey.equals(pocket)) {
      const ixs = tx.transaction.message.instructions as any[]
      const tok = ixs.find((i) => i.program === 'spl-token' && i.parsed?.type === 'transferChecked')
      const sol = ixs.find((i) => i.program === 'system' && i.parsed?.type === 'transfer')
      const amount = BigInt(tok ? tok.parsed.info.tokenAmount.amount : sol.parsed.info.lamports)
      paid.push({ k: p.k, entropy: p.entropy, amount, usd: gift.usd, sig, to: tok ? tok.parsed.info.destination : sol.parsed.info.destination })
    }
  }
  if (!setup) throw new Error('No Red Pocket setup memo found for this address')
  paid.sort((a, b) => a.k - b.k)
  console.log(`pocket   ${pocketAddr} (${cluster})`)
  console.log(`setup    ${setup.sig}`)
  console.log(`         n=${setup.n} split=${setup.split} commit=${setup.commit} total=${setup.totalRaw} raw units`)
  for (const p of paid) console.log(`payout ${p.k}/${setup.n}  ${p.amount} raw ($${p.usd.toFixed(2)})  entropy=${p.entropy}  ${p.sig.slice(0, 20)}…`)
  if (!seed) {
    console.log('not ended yet: the seed is revealed when the host ends the pocket')
    return
  }
  console.log(`end      ${endSig}`)
  console.log(`         seed=${seed}`)
  const commitOk = commitOf(seed) === setup.commit
  const ks = paid.map((p) => p.k)
  const orderOk = ks.every((k, i) => k === i + 1)
  const expect = replayDraw(setup.totalRaw, setup.n, setup.split, seed, paid.map((p) => p.entropy))
  const drawOk = orderOk && expect.every((v, i) => v === paid[i].amount)
  console.log(`${commitOk ? 'PASS' : 'FAIL'}  sha256(seed) matches the commit made before anyone joined`)
  console.log(`${drawOk ? 'PASS' : 'FAIL'}  every payout equals the replayed draw (${expect.join(', ')})`)
  if (!commitOk || !drawOk) process.exitCode = 1
}

;(async () => {
  if (args[0] === '--recent') return recent(args[1])
  if (!args[0]) throw new Error('usage: verify-pocket.ts <pocket address> | --recent <mint>')
  await verify(args[0])
})().catch((e) => {
  console.error(e.message ?? e)
  process.exit(1)
})
