// The in-app wallet's approval gate: signTransactions() parks a request here and opens the /sign screen; the person's
// choice settles the promise when that screen goes away (so the system back gesture counts as Cancel).
import { router } from 'expo-router'
import { useSyncExternalStore } from 'react'
import type { Transaction, VersionedTransaction } from '@solana/web3.js'
import { describeTx, genericSummary, type ApprovalContext, type SignSummary, type TxDetails } from '@/shared/approval'
import { getState } from './engine'

export class SignCancelled extends Error {
  constructor() {
    super('Cancelled')
    this.name = 'SignCancelled'
  }
}

export class SignExpired extends Error {
  constructor() {
    super('Took too long: the network only accepts this for about a minute. Try again.')
    this.name = 'SignExpired'
  }
}

export type Approval = { summary: SignSummary; details: TxDetails[]; ctx: ApprovalContext; startedAt: number }
type Pending = { approval: Approval; resolve: () => void; reject: (e: Error) => void; approved: boolean; expired: boolean }

let pending: Pending | null = null
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())

/** SOL price from the signed passport, for fee and rent lines (null before the first passport). */
export function solUsdNow(): number | null {
  const st = getState()
  const sol = st.passport ? JSON.parse(st.passport.signed.body).tokens?.find((t: any) => t.symbol === 'SOL') : null
  return sol?.priceUsd ?? null
}

function contextNow(): ApprovalContext {
  const st = getState()
  return { cluster: st.settings.cluster, wallet: st.wallet, walletName: st.me.name || null, solUsd: solUsdNow() }
}

/** Show the approval screen and wait. Resolves when the person holds to sign; rejects with SignCancelled otherwise. */
export function requestApproval(txs: (VersionedTransaction | Transaction)[], summary?: SignSummary): Promise<void> {
  if (pending) return Promise.reject(new Error('Another approval is already open'))
  return new Promise<void>((resolve, reject) => {
    pending = { approval: { summary: summary ?? genericSummary(), details: txs.map(describeTx), ctx: contextNow(), startedAt: Date.now() }, resolve, reject, approved: false, expired: false }
    emit()
    try {
      router.push('/sign')
    } catch (e) {
      pending = null
      emit()
      reject(e as Error)
    }
  })
}

export function usePendingApproval(): Approval | null {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb)
      return () => subs.delete(cb)
    },
    () => pending?.approval ?? null,
  )
}

/** The screen's timer ran out (the transaction's blockhash is about to expire). */
export function expireApproval() {
  if (pending) pending.expired = true
}

export function approve() {
  if (pending) pending.approved = true
}

/** Called when the /sign screen unmounts: settle whatever the person chose (default: cancelled). */
export function settleApproval() {
  const p = pending
  if (!p) return
  pending = null
  emit()
  if (p.approved) p.resolve()
  else p.reject(p.expired ? new SignExpired() : new SignCancelled())
}
