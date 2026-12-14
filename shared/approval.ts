// What the in-app wallet shows before it signs. A human headline comes from the caller (data it already has);
// the fee payer, the program list and the signature count are decoded from the transaction itself, so the
// headline cannot hide what is really being signed. Pure: unit-tested in test/approval.test.ts.
import { Transaction, VersionedTransaction } from '@solana/web3.js'
import { fmtPrice, fmtQty, shortAddr } from './format'
import { FAUCET_PROGRAM_ID, type Cluster } from './tokens'

export const LAMPORTS_PER_SIGNATURE = 5000
/** A transaction on a recent blockhash is only valid for about a minute: the approval screen gives up before that. */
export const APPROVAL_TTL_MS = 45_000

const PROGRAM_NAMES: Record<string, string> = {
  '11111111111111111111111111111111': 'System',
  TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA: 'Token',
  TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb: 'Token-2022',
  ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL: 'Associated token account',
  MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr: 'Memo',
  Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo: 'Memo',
  ComputeBudget111111111111111111111111111111: 'Compute budget',
  [FAUCET_PROGRAM_ID]: 'Red Pocket faucet',
}

export type SignKind = 'give' | 'chipin' | 'pocket' | 'kit' | 'close' | 'fund' | 'other'
export type SummaryRow = { label: string; value: string; sub?: string }

/** The caller's human summary. `hero` is the big line, `heroSub` the small one under it. */
export type SignSummary = {
  kind: SignKind
  action: string
  hero: string
  heroSub?: string
  rows: SummaryRow[]
  note?: string
}

export type TxDetails = {
  feePayer: string | null
  signatures: number
  feeLamports: number
  /** first instruction advances a durable nonce: no blockhash expiry */
  durable: boolean
  programs: { id: string; name: string }[]
}

export type ApprovalContext = {
  cluster: Cluster
  wallet: string | null
  walletName?: string | null
  /** SOL price in USD from the signed passport, for the fee line */
  solUsd?: number | null
}

const SYSTEM = '11111111111111111111111111111111'
const nameOf = (id: string) => PROGRAM_NAMES[id] ?? `Unknown program ${shortAddr(id, 4)}`

/** Decode the parts of a transaction that matter for approval. Works for legacy and v0 transactions. */
export function describeTx(tx: VersionedTransaction | Transaction): TxDetails {
  let feePayer: string | null = null
  let signatures = 1
  let ids: string[] = []
  let durable = false
  const isAdvance = (programId: string, data: Uint8Array) => programId === SYSTEM && data.length >= 4 && data[0] === 4 && data[1] === 0 && data[2] === 0 && data[3] === 0
  if (tx instanceof VersionedTransaction) {
    const m = tx.message
    const keys = m.staticAccountKeys.map((k) => k.toBase58())
    feePayer = keys[0] ?? null
    signatures = m.header.numRequiredSignatures
    ids = m.compiledInstructions.map((ix) => keys[ix.programIdIndex])
    const first = m.compiledInstructions[0]
    durable = !!first && isAdvance(keys[first.programIdIndex], first.data)
  } else {
    feePayer = tx.feePayer?.toBase58() ?? tx.signatures[0]?.publicKey.toBase58() ?? null
    signatures = Math.max(1, tx.signatures.length)
    ids = tx.instructions.map((ix) => ix.programId.toBase58())
    const first = tx.instructions[0]
    durable = !!first && isAdvance(first.programId.toBase58(), first.data)
  }
  const seen = new Set<string>()
  const programs = ids
    .filter((id) => id && !seen.has(id) && seen.add(id))
    .map((id) => ({ id, name: nameOf(id) }))
  return { feePayer, signatures, feeLamports: signatures * LAMPORTS_PER_SIGNATURE, durable, programs }
}

/** Several transactions in one approval: fees add up, programs are listed once, a different fee payer is kept. */
export function mergeDetails(ds: TxDetails[]): TxDetails {
  if (ds.length <= 1) return ds[0] ?? { feePayer: null, signatures: 0, feeLamports: 0, durable: false, programs: [] }
  const seen = new Set<string>()
  return {
    feePayer: ds.every((d) => d.feePayer === ds[0].feePayer) ? ds[0].feePayer : null,
    signatures: ds.reduce((a, d) => a + d.signatures, 0),
    feeLamports: ds.reduce((a, d) => a + d.feeLamports, 0),
    durable: ds.every((d) => d.durable),
    programs: ds.flatMap((d) => d.programs).filter((p) => !seen.has(p.id) && seen.add(p.id)),
  }
}

export const networkLabel = (c: Cluster) => (c === 'devnet' ? 'Devnet' : 'Mainnet')

/** 5000 -> "0.000005 SOL" */
export function fmtSol(lamports: number): string {
  const s = (lamports / 1e9).toFixed(9).replace(/0+$/, '').replace(/\.$/, '')
  return `${s} SOL`
}

export function fmtUsdSmall(v: number): string {
  if (!Number.isFinite(v)) return ''
  if (v >= 0.01) return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  return `$${Number(v.toPrecision(2))}`
}

export const usdText = (v: number) => `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const hhmm = (sec: number) => {
  const d = new Date(sec * 1000)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export const walletLine = (ctx: ApprovalContext) =>
  ctx.wallet ? (ctx.walletName ? `${ctx.walletName} · ${shortAddr(ctx.wallet)}` : shortAddr(ctx.wallet)) : 'No wallet'

/** "0.000005 SOL · $0.00065", or who pays when it is not this wallet (the devnet faucet pays its own fee). */
export function feeRow(d: TxDetails, ctx: ApprovalContext): SummaryRow {
  const sol = fmtSol(d.feeLamports)
  const usd = ctx.solUsd ? ` · ${fmtUsdSmall((d.feeLamports / 1e9) * ctx.solUsd)}` : ''
  if (d.feePayer && ctx.wallet && d.feePayer !== ctx.wallet) return { label: 'Network fee', value: 'Paid by the faucet', sub: `${sol}${usd}` }
  return { label: 'Network fee', value: `${sol}${usd}` }
}

/** The card under the hero: the caller's rows, then fee, network and the signing wallet (always present). */
export function approvalRows(s: SignSummary, d: TxDetails, ctx: ApprovalContext): SummaryRow[] {
  return [
    ...s.rows,
    feeRow(d, ctx),
    { label: 'Network', value: networkLabel(ctx.cluster), sub: ctx.cluster === 'devnet' ? 'Test money, no real value' : undefined },
    { label: 'Signing as', value: walletLine(ctx) },
  ]
}

/** How long the approval screen may stay open: null for a durable-nonce transaction, which never expires. */
export const approvalTtlMs = (d: TxDetails): number | null => (d.durable ? null : APPROVAL_TTL_MS)

/** The collapsible "Details" rows, straight from the transaction. */
export function detailRows(d: TxDetails, ctx: ApprovalContext): SummaryRow[] {
  const who = !d.feePayer ? 'Unknown' : d.feePayer === ctx.wallet ? `This wallet · ${shortAddr(d.feePayer)}` : `Not this wallet · ${shortAddr(d.feePayer)}`
  return [
    { label: 'Fee payer', value: who },
    { label: 'Programs', value: d.programs.length ? d.programs.map((p) => p.name).join(', ') : 'None' },
    { label: 'Signatures', value: `${d.signatures}${d.signatures > 1 ? ' (the others are already on it)' : ''}` },
  ]
}

/** Shown when a caller passes no summary: the screen still lists what the transaction does. */
export function genericSummary(): SignSummary {
  return {
    kind: 'other',
    action: 'Sign a transaction',
    hero: 'Approve',
    heroSub: 'Red Pocket has no description for this one',
    rows: [],
    note: 'Check the details below before you sign.',
  }
}

// ---------------------------------------------------------------- summaries, built from data the caller already has
const coinLine = (symbol: string, qty?: number) => (symbol === 'USDC' || qty == null ? `in ${symbol}` : `≈ ${fmtQty(qty, symbol)}`)

export type GiveInput = {
  usd: number
  symbol: string
  qty: number
  /** USD per coin from the passport snapshot the gift is priced with */
  rate: number
  snapshotAt?: number | null
  toName: string
  toWallet: string
}

/** One gift to a person (works offline). */
export function giveSummary(i: GiveInput): SignSummary {
  return {
    kind: 'give',
    action: 'You are giving',
    hero: usdText(i.usd),
    heroSub: fmtQty(i.qty, i.symbol),
    rows: [
      { label: 'To', value: i.toName, sub: shortAddr(i.toWallet) },
      { label: 'Price', value: `${fmtPrice(i.rate)} per ${i.symbol}`, sub: `Locked at CoinGecko${i.snapshotAt ? ` · snapshot ${hhmm(i.snapshotAt)}` : ''}` },
    ],
    note: 'Works offline: settles when any phone is online',
  }
}

/** A chip-in to someone's pocket: an ordinary gift to the pocket address. */
export function chipInSummary(i: GiveInput & { host: string }): SignSummary {
  const g = giveSummary({ ...i, toName: `${i.host}'s pocket` })
  return { ...g, kind: 'chipin', action: 'You are chipping in', note: 'Adds to the pot. Works offline, settles when any phone is online' }
}

export function pocketSummary(i: { usd: number; symbol: string; qty?: number; n: number; split: 'lucky' | 'equal'; pocket?: string }): SignSummary {
  return {
    kind: 'pocket',
    action: 'You are starting a pocket',
    hero: usdText(i.usd),
    heroSub: `${coinLine(i.symbol, i.qty)} · ${i.n} shares · ${i.split === 'lucky' ? 'Lucky split' : 'Equal split'}`,
    rows: [
      { label: 'Funds', value: 'The pocket key on this phone', sub: i.pocket ? shortAddr(i.pocket) : undefined },
      { label: 'Ending it', value: 'Unopened shares come back to you' },
    ],
    note: 'Funds the pocket key on this phone',
  }
}

export function kitSummary(i: { count: number; rentLamports: number; solUsd?: number | null }): SignSummary {
  const usd = i.solUsd ? ` ≈ ${fmtUsdSmall((i.rentLamports / 1e9) * i.solUsd)}` : ''
  return {
    kind: 'kit',
    action: 'You are preparing',
    hero: `${i.count} envelope${i.count === 1 ? '' : 's'}`,
    heroSub: 'Offline kit · durable nonce accounts',
    rows: [
      { label: 'Rent', value: `${fmtSol(i.rentLamports)}${usd}`, sub: 'Refundable when you close them' },
      { label: 'Creates', value: `${i.count} nonce account${i.count === 1 ? '' : 's'} owned by you` },
    ],
    note: 'Red Pocket never holds your funds',
  }
}

export function closeSummary(i: { count: number; refundLamports: number; solUsd?: number | null }): SignSummary {
  const usd = i.solUsd ? fmtUsdSmall((i.refundLamports / 1e9) * i.solUsd) : undefined
  return {
    kind: 'close',
    action: 'You are reclaiming',
    hero: fmtSol(i.refundLamports),
    heroSub: usd ? `${usd} of rent back to your wallet` : 'Rent back to your wallet',
    rows: [{ label: 'Closes', value: `${i.count} unused nonce account${i.count === 1 ? '' : 's'}`, sub: 'Envelopes in use are kept' }],
    note: 'Closed envelopes can no longer be given offline',
  }
}

export function fundSummary(i: { solGrant?: number }): SignSummary {
  return {
    kind: 'fund',
    action: 'You are getting',
    hero: 'Test money',
    heroSub: `${i.solGrant ?? 0.1} SOL + test USDC, BONK and WIF`,
    rows: [
      { label: 'From', value: 'Red Pocket devnet faucet' },
      { label: 'Value', value: 'None, devnet test tokens' },
    ],
    note: 'The faucet already signed. Your wallet co-signs to receive',
  }
}
