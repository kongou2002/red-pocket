// Red Pocket engine: offline kit (nonces, balances, price passport), the relay mesh, settlement, receipts.
// UI components subscribe with useEngine(); MWA signing happens in components and is handed in here.
import AsyncStorage from '@react-native-async-storage/async-storage'
import { Connection, NonceAccount, PublicKey, VersionedTransaction } from '@solana/web3.js'
import { getAssociatedTokenAddressSync } from '@solana/spl-token'
import { useSyncExternalStore } from 'react'
import { buildGiftTx, giftMemo, giftValue, inspectGiftTx, makePacket, paysOwner, snapshotHash, verifyPacket } from '@/shared/gift'
import { verifyPassport } from '@/shared/passport'
import { buildNonceCloseTx, buildNonceSetupTx, NONCE_ACCOUNT_LENGTH, NONCE_RENT_LAMPORTS_FALLBACK, nonceSeeds, setupCost, type NonceSeed } from '@/shared/nonce'
import { CLUSTERS, clusterMint, GIFT_TOKENS, type Cluster } from '@/shared/tokens'
import { SimTransport, type Neighbour, type Transport } from './transport'

/** Builds start on devnet (free test funds); EXPO_PUBLIC_DEFAULT_CLUSTER=mainnet-beta flips it. Switchable in Settings. */
export const DEFAULT_CLUSTER: Cluster = process.env.EXPO_PUBLIC_DEFAULT_CLUSTER === 'mainnet-beta' ? 'mainnet-beta' : 'devnet'

/**
 * Solana JSON-RPC goes through the Red Pocket API (/api/rpc/<cluster>) so no RPC provider key ships in the APK.
 * The API forwards reads and already-signed Red Pocket transactions only. No websockets: confirmations are polled.
 */
export function rpcUrl(cluster: Cluster = state.settings.cluster) {
  return `${state.settings.proxyUrl}/api/rpc/${cluster}`
}
const connections = new Map<string, Connection>()
export function connectionFor(cluster: Cluster = state.settings.cluster): Connection {
  const url = rpcUrl(cluster)
  let c = connections.get(url)
  if (!c) {
    c = new Connection(url, { commitment: 'confirmed', disableRetryOnRateLimit: true })
    connections.set(url, c)
  }
  return c
}
export const clusterLabel = (c: Cluster = state.settings.cluster) => CLUSTERS[c].label

export type Signed = { body: string; sig: string; signer: string; minis?: Record<string, Signed> }
import type { Hop, Packet } from '@/shared/gift'
import { DEFAULT_API_URL as POLICY_DEFAULT_API_URL, sanitizeSettings } from '@/shared/settings-policy'
import { DEV_BUILD } from './dev'
import { OFFLINE_CAP_USD, PACKET_VERSION, doubleSigned, hopToken, sanitizePacket } from '@/shared/gift'
const rnd = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n))
import { newRadioId, relayEvictions } from '@/shared/peers'
import { receiptTrust, verifyAttestation } from '@/shared/receipt'
import * as SecureStore from 'expo-secure-store'
import { Keypair } from '@solana/web3.js'
import bs58 from 'bs58'
import { ed25519 } from '@noble/curves/ed25519'
import { commitOf, isHex, newEntropy, newSeed, parsePayoutMsg, payoutMsg, pickIndex, setupMemo, endMemo, splitShares, POCKET_MAX_PEOPLE, POCKET_MAX_USD, type Split } from '@/shared/pocket'
import { buildPocketEndTx, buildPocketSetupTx } from '@/shared/pocket-tx'
export type { Hop, Packet }

/**
 * Red Pocket API (Go backend: signed CoinGecko passports, Solana RPC relay, devnet faucet). Release builds default to the
 * hosted instance. Override at build time with EXPO_PUBLIC_API_URL, at run time in Settings, or with
 * redpocket://config?proxy=http://localhost:8790 for the emulator demo.
 */
export const DEFAULT_API_URL = (process.env.EXPO_PUBLIC_API_URL || POLICY_DEFAULT_API_URL).replace(/\/$/, '')
export type Receipt = {
  id: string
  signature: string
  slot: number | null
  status: 'confirmed' | 'failed'
  err?: string
  /** Anonymous hop tokens (how many phones carried it), never names or radio ids. */
  route: { tok: string; online: boolean }[]
  at: number
  valueAtTap: { usd: number; rate: number; fetchedAt: number }
  valueAtSettlement?: { usd: number; rate: number; fetchedAt: number } | null
  latestQuote?: Signed | null
  /** API-signed settlement proof (shared/receipt.ts). Without one, a receipt from another phone is only a hint. */
  attestation?: Signed | null
}
export type Role = 'giver' | 'receiver' | 'relay'
export type PacketRecord = {
  packet: Packet
  role: Role
  status: 'carrying' | 'submitting' | 'confirmed' | 'failed'
  receivedFrom?: string
  /** This phone's own hop token for this packet (local only). */
  myTok?: string
  /** The giver's local note of who it was for (never sent). */
  toName?: string
  /** This phone submitted it and saw it on the chain (local only). */
  settledHere?: boolean
  /** Another held packet spends the same durable nonce with a different signature: at most one can land. */
  doubleSigned?: boolean
  forwardedTo: string[]
  /** Only verified receipts (this phone checked the chain, or a valid API attestation) land here. */
  receipt?: Receipt
  /** "A nearby phone says it settled": shown as pending, never trusted, never stops this phone from submitting. */
  hint?: Receipt
  opened?: boolean
  firstSeen: number
  /** Lucky pocket this packet belongs to (payout from it, or a chip-in to it). */
  pocket?: string
  pocketKind?: 'payout' | 'chip'
}
/** cluster missing = devnet (kits made before the network switch existed). seed set = created by this wallet (closable). */
export type NonceSlot = { account: string; value: string | null; state: 'ready' | 'used'; giftId?: string; cluster?: Cluster; seed?: string }
const slotCluster = (n: NonceSlot): Cluster => n.cluster ?? 'devnet'
/** A lucky pocket this phone hosts. Secrets (pocket key, seed) live in the Keystore, never here. */
export type HostPocket = {
  id: string // the pocket's public key
  cluster: Cluster
  symbol: string
  mint: string
  decimals: number
  totalRaw: string
  totalUsd: number
  n: number
  split: Split
  commit: string
  shares: string[] // remaining share amounts (raw)
  nonces: { account: string; value: string }[] // unused durable nonces now owned by the pocket key
  claims: { packetId: string; name: string; wallet: string; amountRaw: string; usd: number; entropy: string; nonce: string; at: number; via?: 'nearby' | 'link'; reported?: boolean }[]
  /** Published for invite links (the API hands out slots; this phone pays them while online). */
  link?: boolean
  linkClosed?: boolean
  status: 'live' | 'ended'
  createdAt: number
  setupSig: string
  endSig?: string
}
/** A pocket announced by a nearby host (joiner side, not persisted). */
export type NearbyPocket = {
  id: string
  from: string // radio id of the host phone
  host: string
  symbol: string
  totalUsd: number
  n: number
  split: Split
  claims: { name: string; usd: number }[]
  at: number
}
export type Offer = { offerId: string; from: string; fromName: string; usd: number; symbol: string; at: number }
export type Peer = Neighbour & { wallet?: string; receiving?: boolean; online?: boolean; seen: number }
export type PassportState = {
  signed: Signed
  fetchedAt: number
  source: 'proxy' | 'mesh'
  via?: string
  receivedAt: number
}

export type State = {
  me: { id: string; name: string }
  /** First-run setup finished (name, wallet, optional faucet + kit). */
  onboarded: boolean
  settings: { proxyUrl: string; simUrl: string; transport: 'sim' | 'nearby' | 'off'; cluster: Cluster }
  online: boolean
  onlineCheckedAt: number
  transportStatus: string
  wallet: string | null
  receiving: boolean
  /** Radio ids this phone used before (rotated every radio start); local only, to recognise its own hops. */
  pastIds: string[]
  passport: PassportState | null
  nonces: NonceSlot[]
  balances: Record<string, string> // mint on the current cluster ('native' for SOL) -> raw amount
  balancesAt: number
  peers: Peer[]
  /** Incoming "X wants to give you $N" offers waiting for this phone's answer (not persisted). */
  offers: Offer[]
  packets: Record<string, PacketRecord>
  log: { at: number; text: string }[]
  ready: boolean
  pockets: Record<string, HostPocket>
  nearbyPockets: Record<string, NearbyPocket>
  /** Pockets this phone asked to join: pocket id -> entropy sent (not persisted). */
  myJoins: Record<string, { entropy: string; at: number; error?: string }>
}

const DEFAULTS: State = {
  me: { id: '', name: '' },
  onboarded: false,
  settings: { proxyUrl: DEFAULT_API_URL, simUrl: 'ws://localhost:8791', transport: 'nearby', cluster: DEFAULT_CLUSTER },
  online: false,
  onlineCheckedAt: 0,
  transportStatus: 'off',
  wallet: null,
  receiving: false,
  offers: [],
  pastIds: [],
  passport: null,
  nonces: [],
  balances: {},
  balancesAt: 0,
  peers: [],
  packets: {},
  log: [],
  ready: false,
  pockets: {},
  nearbyPockets: {},
  myJoins: {},
}

const PERSIST: (keyof State)[] = ['me', 'onboarded', 'settings', 'passport', 'nonces', 'balances', 'balancesAt', 'packets', 'log', 'pastIds', 'pockets']
const KEY = 'redpocket:v1'

let state: State = DEFAULTS
const listeners = new Set<() => void>()
let saveTimer: ReturnType<typeof setTimeout> | null = null

function set(patch: Partial<State> | ((s: State) => Partial<State>)) {
  const p = typeof patch === 'function' ? patch(state) : patch
  state = { ...state, ...p }
  listeners.forEach((l) => l())
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    const out: Record<string, unknown> = {}
    for (const k of PERSIST) out[k] = state[k]
    AsyncStorage.setItem(KEY, JSON.stringify(out)).catch(() => {})
  }, 300)
}
export function getState() {
  return state
}
export function useEngine<T>(sel: (s: State) => T): T {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => sel(state),
  )
}
export function log(text: string) {
  set((s) => ({ log: [{ at: Date.now(), text }, ...s.log].slice(0, 120) }))
}

const now = () => Math.floor(Date.now() / 1000)
const randomId = () => Math.random().toString(36).slice(2, 10)
/** The name other phones see. Chosen at onboarding; a neutral fallback until then. */
export const displayName = (s: State = state) => s.me.name || `Phone ${s.me.id.slice(0, 4).toUpperCase()}`

// ---------------------------------------------------------------- lifecycle
let transport: Transport | null = null
let timers: ReturnType<typeof setInterval>[] = []

export async function boot() {
  if (state.ready) return
  try {
    const raw = await AsyncStorage.getItem(KEY)
    if (raw) {
      const saved = JSON.parse(raw)
      state = { ...state, ...saved, settings: { ...DEFAULTS.settings, ...(saved.settings ?? {}) } }
    }
  } catch {}
  if (!state.me.id) state = { ...state, me: { id: randomId(), name: '' } }
  if (!DEV_BUILD && state.settings.transport === 'sim') state = { ...state, settings: { ...state.settings, transport: 'nearby' } }
  // The app may have been killed mid-submission: those envelopes go back to the queue.
  const packets = Object.fromEntries(
    Object.entries(state.packets).map(([id, r]) => [id, r.status === 'submitting' ? { ...r, status: 'carrying' as const } : r]),
  )
  set({ ready: true, peers: [], packets, receiving: false, offers: [], nearbyPockets: {}, myJoins: {} })
  const queued = Object.values(packets).filter((r) => r.status === 'carrying').length
  if (queued) log(`Restored ${queued} envelope${queued > 1 ? 's' : ''} from the queue`)
  // A stranger sees the welcome first; radios (and their permission prompts) start once onboarding is done.
  if (state.onboarded) restartTransport()
  checkOnline()
  timers.push(setInterval(checkOnline, 5000))
  timers.push(setInterval(() => state.peers.length && announcePockets(), 5000))
  timers.push(setInterval(() => hostPoll().catch(() => {}), 5000))
  timers.push(setInterval(() => state.online && refreshOnline().catch(() => {}), 60_000))
}

const isMyId = (id: string) => id === state.me.id || state.pastIds.includes(id)

/** A fresh radio id every time the radio starts, so a phone can't be tracked across sessions. */
function rotateRadioId() {
  const id = newRadioId((n) => globalThis.crypto.getRandomValues(new Uint8Array(n)))
  set((s) => ({ me: { ...s.me, id }, pastIds: [s.me.id, ...s.pastIds].filter(Boolean).slice(0, 50) }))
}

export function restartTransport() {
  transport?.stop()
  transport = null
  set({ peers: [], transportStatus: 'off' })
  if (state.settings.transport === 'sim') transport = new SimTransport(state.settings.simUrl)
  else if (state.settings.transport === 'nearby') {
    try {
      // Loaded lazily so the app still runs where the native module is unavailable.
      const { NearbyTransport } = require('./transport-nearby')
      transport = new NearbyTransport()
    } catch (e: any) {
      log(`Nearby unavailable: ${e?.message ?? e}`)
      set({ transportStatus: 'needs:unsupported' })
    }
  }
  if (!transport) return
  transport.onStatus((s) => set({ transportStatus: s }))
  transport.onNeighbours((nbs) => {
    const prev = new Map(state.peers.map((p) => [p.id, p]))
    const peers = nbs.map((n) => ({ ...(prev.get(n.id) ?? {}), ...n, seen: Date.now() }))
    set({ peers })
    sayHello()
    for (const n of nbs) if (!prev.has(n.id)) onNewNeighbour(n.id)
  })
  ;(transport as any).onWarn?.((m: string) => log(m))
  transport.onFrame((f) => handleFrame(f).catch((e) => log(`frame error: ${e?.message ?? e}`)))
  rotateRadioId()
  transport.start({ id: state.me.id, name: displayName() })
}

export function updateSettings(raw: Partial<State['settings']>) {
  const patch = sanitizeSettings(raw, DEV_BUILD) as Partial<State['settings']>
  const clusterChanged = patch.cluster && patch.cluster !== state.settings.cluster
  set((s) => ({ settings: { ...s.settings, ...patch } }))
  if (patch.transport || patch.simUrl) restartTransport()
  if (clusterChanged || patch.proxyUrl) {
    set({ balances: {}, balancesAt: 0, online: false })
    if (clusterChanged) log(`Network: Solana ${clusterLabel()}`)
    checkOnline()
  }
}
export function rename(name: string) {
  const clean = name.replace(/[|]/g, '').trim().slice(0, 16)
  if (!clean || clean === state.me.name) return
  set((s) => ({ me: { ...s.me, name: clean } }))
  if (state.onboarded) restartTransport()
}
export function setOnboarded(done: boolean) {
  if (done === state.onboarded) return
  set({ onboarded: done })
  if (done) restartTransport()
  else {
    transport?.stop()
    transport = null
    set({ peers: [], transportStatus: 'off' })
  }
}
export function setWallet(wallet: string | null) {
  if (wallet === state.wallet) return
  set({ wallet })
  sayHello()
  if (wallet && state.online) refreshOnline().catch(() => {})
}
let receivingTimer: ReturnType<typeof setTimeout> | null = null
/** Visible to givers only while a receive screen is open, and never longer than 2 minutes at a time. */
export function setReceiving(receiving: boolean) {
  if (receivingTimer) clearTimeout(receivingTimer)
  receivingTimer = receiving ? setTimeout(() => setReceiving(false), 120_000) : null
  set({ receiving })
  sayHello()
}

// ---------------------------------------------------------------- connectivity
async function checkOnline() {
  let ok = false
  try {
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), 3000)
    const res = await fetch(rpcUrl(), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getHealth' }),
      signal: ctrl.signal,
    })
    clearTimeout(t)
    ok = res.ok && !(await res.json()).error
  } catch {}
  const was = state.online
  set({ online: ok, onlineCheckedAt: Date.now() })
  if (ok !== was) {
    log(
      ok
        ? `Online: Solana ${clusterLabel()} reachable through the Red Pocket API`
        : `Offline (no internet or Red Pocket API unreachable). You can still give and relay; envelopes settle later.`,
    )
    sayHello()
    if (ok) {
      refreshOnline().catch(() => {})
      submitPending()
    }
  }
}

/** While online: fresh passport from the proxy, nonce values and balances. */
export async function refreshOnline() {
  await Promise.allSettled([fetchPassport(), refreshNonces(), refreshBalances()])
}

export async function fetchPassport(): Promise<PassportState | null> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), 12000)
  try {
    const res = await fetch(`${state.settings.proxyUrl}/api/passport`, { signal: ctrl.signal })
    const signed = (await res.json()) as Signed
    const v = verifyPassport(signed)
    if (!v.ok) throw new Error(v.error)
    const p: PassportState = { signed, fetchedAt: v.passport.fetchedAt, source: 'proxy', receivedAt: Date.now() }
    if (!state.passport || p.fetchedAt >= state.passport.fetchedAt) set({ passport: p })
    return p
  } catch (e: any) {
    log(`Price passport fetch failed: ${e?.message ?? e}`)
    return null
  } finally {
    clearTimeout(t)
  }
}

export function passportData() {
  if (!state.passport) return null
  return JSON.parse(state.passport.signed.body)
}

export const myNonces = (s: State = state) => s.nonces.filter((n) => slotCluster(n) === s.settings.cluster)

async function refreshNonces() {
  const cluster = state.settings.cluster
  const mine = myNonces()
  if (!mine.length) return
  const infos = await connectionFor(cluster).getMultipleAccountsInfo(mine.map((n) => new PublicKey(n.account)))
  const byAccount = new Map(mine.map((n, i) => [n.account, infos[i]]))
  set((s) => ({
    nonces: s.nonces.map((n) => {
      if (slotCluster(n) !== cluster || !byAccount.has(n.account)) return n
      const info = byAccount.get(n.account)
      if (!info) return n
      const value = NonceAccount.fromAccountData(info.data).nonce
      // A used slot becomes ready again once its nonce value has moved on (gift landed or was revoked).
      if (n.state === 'used' && value !== n.value) return { account: n.account, value, state: 'ready', cluster: n.cluster, seed: n.seed }
      return { ...n, value }
    }),
  }))
}

async function refreshBalances() {
  if (!state.wallet) return
  const cluster = state.settings.cluster
  const connection = connectionFor(cluster)
  const owner = new PublicKey(state.wallet)
  const balances: Record<string, string> = {}
  balances.native = String(await connection.getBalance(owner))
  const res = await connection.getParsedTokenAccountsByOwner(owner, {
    programId: new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'),
  })
  for (const a of res.value) {
    const info = a.account.data.parsed.info
    balances[info.mint] = String(BigInt(balances[info.mint] ?? '0') + BigInt(info.tokenAmount.amount))
  }
  if (cluster === state.settings.cluster) set({ balances, balancesAt: Date.now() })
}

// ---------------------------------------------------------------- offline kit (online, non-custodial)
/** Poll until confirmed (the RPC proxy has no websocket). Throws on a failed or expired transaction. */
async function confirmPolled(connection: Connection, signature: string, lastValidBlockHeight: number) {
  for (let i = 0; i < 60; i++) {
    const st = (await connection.getSignatureStatuses([signature])).value[0]
    if (st?.err) throw new Error(`transaction failed: ${JSON.stringify(st.err)}`)
    if (st && (st.confirmationStatus === 'confirmed' || st.confirmationStatus === 'finalized')) return st.slot
    if (i % 5 === 4 && (await connection.getBlockHeight('confirmed')) > lastValidBlockHeight) throw new Error('transaction expired')
    await new Promise((res) => setTimeout(res, 1500))
  }
  throw new Error('not confirmed in time')
}

async function sendSigned(signed: { serialize(): Uint8Array }, cluster: Cluster, lastValidBlockHeight: number) {
  const connection = connectionFor(cluster)
  const sig = await connection.sendRawTransaction(signed.serialize(), { maxRetries: 5 })
  await confirmPolled(connection, sig, lastValidBlockHeight)
  return sig
}

/** Up-front price of an offline kit on the current cluster: nonce rent (refundable) + one signature fee. */
export async function kitCost(count = 3) {
  let rent = NONCE_RENT_LAMPORTS_FALLBACK
  try {
    rent = await connectionFor().getMinimumBalanceForRentExemption(NONCE_ACCOUNT_LENGTH)
  } catch {}
  return { count, rentEach: rent, ...setupCost(count, rent) }
}

export type KitPlan = { cluster: Cluster; tx: VersionedTransaction; seeds: NonceSeed[]; lastValidBlockHeight: number; cost: Awaited<ReturnType<typeof kitCost>> }

/** Build the kit transaction: the giver's wallet pays rent + fee and is the only signer. Nothing is custodial. */
export async function prepareKit(wallet: string, count = 3): Promise<KitPlan> {
  const cluster = state.settings.cluster
  const cost = await kitCost(count)
  const { blockhash, lastValidBlockHeight } = await connectionFor(cluster).getLatestBlockhash('confirmed')
  const seeds = nonceSeeds(wallet, count, randomId())
  const tx = buildNonceSetupTx({ wallet, seeds, rentLamports: cost.rentEach, blockhash })
  return { cluster, tx, seeds, lastValidBlockHeight, cost }
}

export async function finishKit(signed: { serialize(): Uint8Array }, plan: KitPlan) {
  const sig = await sendSigned(signed, plan.cluster, plan.lastValidBlockHeight)
  const fresh: NonceSlot[] = plan.seeds.map((s) => ({ account: s.address, seed: s.seed, cluster: plan.cluster, value: null, state: 'ready' }))
  set((s) => ({ nonces: [...s.nonces, ...fresh] }))
  await refreshOnline()
  log(`Offline kit ready on ${clusterLabel(plan.cluster)}: ${fresh.length} durable nonces, setup tx ${sig.slice(0, 8)}…`)
  return sig
}

export type ClosePlan = { cluster: Cluster; tx: VersionedTransaction; accounts: { address: string; lamports: number }[]; lastValidBlockHeight: number; refundLamports: number }

/**
 * Close the wallet's unused nonce accounts and withdraw their rent back to the wallet. Slots holding a gift that has
 * not settled are kept: closing them would cancel that gift.
 */
export async function prepareClose(wallet: string): Promise<ClosePlan | null> {
  const cluster = state.settings.cluster
  const connection = connectionFor(cluster)
  const candidates = myNonces().filter((n) => n.state === 'ready')
  if (!candidates.length) return null
  const infos = await connection.getMultipleAccountsInfo(candidates.map((n) => new PublicKey(n.account)))
  const accounts: ClosePlan['accounts'] = []
  candidates.forEach((n, i) => {
    const info = infos[i]
    if (!info) return
    const data = NonceAccount.fromAccountData(info.data)
    if (data.authorizedPubkey.toBase58() === wallet) accounts.push({ address: n.account, lamports: info.lamports })
  })
  if (!accounts.length) return null
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed')
  const tx = buildNonceCloseTx({ wallet, accounts: accounts.slice(0, 20), blockhash })
  const used = accounts.slice(0, 20)
  return { cluster, tx, accounts: used, lastValidBlockHeight, refundLamports: used.reduce((a, b) => a + b.lamports, 0) }
}

export async function finishClose(signed: { serialize(): Uint8Array }, plan: ClosePlan) {
  const sig = await sendSigned(signed, plan.cluster, plan.lastValidBlockHeight)
  const closed = new Set(plan.accounts.map((a) => a.address))
  set((s) => ({ nonces: s.nonces.filter((n) => !(slotCluster(n) === plan.cluster && closed.has(n.account))) }))
  await refreshOnline()
  log(`Closed ${closed.size} nonce accounts, ${(plan.refundLamports / 1e9).toFixed(6)} SOL rent back to your wallet (${sig.slice(0, 8)}…)`)
  return sig
}

/** Devnet only: test SOL + test USDC from the shared faucet, in a transaction the wallet co-signs. */
export async function requestDevnetFunds(wallet: string) {
  if (state.settings.cluster !== 'devnet') throw new Error('Test funds exist only on devnet')
  const res = await fetch(`${state.settings.proxyUrl}/api/devnet/fund`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ wallet }),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? 'devnet faucet failed')
  return data as { tx: string; lastValidBlockHeight: number; solGrant: number }
}

export async function finishDevnetFunds(signed: { serialize(): Uint8Array }, data: { lastValidBlockHeight: number; solGrant: number }) {
  const sig = await sendSigned(signed, 'devnet', data.lastValidBlockHeight)
  await refreshBalances()
  log(`Devnet test funds received: ${data.solGrant} SOL + test USDC (${sig.slice(0, 8)}…)`)
  return sig
}

// ---------------------------------------------------------------- giving (works offline)
/** How many offline envelopes (ready durable nonces) this wallet has on the current network. */
export function myNoncesReady() {
  return myNonces().filter((n) => n.state === 'ready' && n.value).length
}

export function readyNonce() {
  return myNonces().find((n) => n.state === 'ready' && n.value)
}

export function buildGift(input: { to: string; symbol: string; amount: number; usd: number; greeting: string }) {
  if (!state.wallet) throw new Error('Connect your wallet first')
  const token = GIFT_TOKENS.find((t) => t.symbol === input.symbol)
  if (!token) throw new Error('Unknown token')
  const nonce = readyNonce()
  if (!nonce) throw new Error('No durable nonce ready. Prepare the offline kit while online.')
  const passport = state.passport?.signed
  const mini = passport?.minis?.[input.symbol]
  if (!passport || !mini) throw new Error('No CoinGecko price passport yet. Fetch one while online.')
  const entry = JSON.parse(mini.body).tokens[0]
  const cluster = state.settings.cluster
  const mint = clusterMint(token, cluster)
  if (input.usd > OFFLINE_CAP_USD) throw new Error(`Offline gifts are limited to $${OFFLINE_CAP_USD} each`)
  const amountRaw = BigInt(Math.floor(input.amount * 10 ** token.decimals))
  const have = BigInt(state.balances[mint] ?? '0')
  if (amountRaw > have) throw new Error(`Not enough ${token.symbol} in this wallet`)
  const memo = giftMemo({ usd: input.usd, rate: entry.priceUsd, snap: snapshotHash(mini), msg: input.greeting })
  const tx = buildGiftTx({
    from: state.wallet,
    to: input.to,
    mint,
    decimals: token.decimals,
    amountRaw,
    nonceAccount: nonce.account,
    nonceValue: nonce.value!,
    memo,
  })
  return { tx, nonce, mini, token, amountRaw, mint, cluster }
}

/** Called right after MWA signTransactions returns. The nonce slot is burned locally before anything leaves. */
export function handOver(
  signed: VersionedTransaction,
  built: ReturnType<typeof buildGift>,
  target: { peerId?: string; name: string; wallet: string },
  extra: Pick<PacketRecord, 'pocket' | 'pocketKind'> = {},
) {
  const signedTx = Buffer.from(signed.serialize()).toString('base64')
  const packet = makePacket({
    signedTx,
    priceSnapshot: built.mini,
    from: { name: displayName() },
    symbol: built.token.symbol,
    cluster: built.cluster,
  })
  const myTok = hopToken(rnd)
  packet.hopPath = [{ tok: myTok, online: state.online, at: now() }]
  set((s) => ({
    nonces: s.nonces.map((n) => (n.account === built.nonce.account ? { ...n, state: 'used', giftId: packet.id } : n)),
    balances: {
      ...s.balances,
      [built.mint]: String(BigInt(s.balances[built.mint] ?? '0') - built.amountRaw),
    },
    packets: { ...s.packets, [packet.id]: { packet, role: 'giver', status: 'carrying', forwardedTo: [], firstSeen: Date.now(), myTok, toName: target.name, ...extra } },
  }))
  if (target.peerId) {
    transport?.send(target.peerId, { t: 'packet', packet })
    markForwarded(packet.id, target.peerId)
    log(`Handed a red envelope to ${target.name} (${state.online ? 'online' : 'offline'})`)
  }
  if (state.online) submit(packet.id)
  return packet
}

/** Deep-link / QR form of a packet (fallback transport). */
export function packetLink(p: Packet) {
  const b64 = Buffer.from(JSON.stringify(p), 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `redpocket://open?p=${b64}`
}
export function acceptLink(p64: string) {
  const json = Buffer.from(p64.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')
  const packet = JSON.parse(json) as Packet
  return acceptPacket(packet, { id: 'link', name: 'QR / link' })
}

// ---------------------------------------------------------------- mesh protocol
function sayHello() {
  announcePockets()
  transport?.broadcast({
    t: 'hello',
    name: displayName(),
    receiving: state.receiving && !!state.wallet,
    online: state.online,
  })
}

function markForwarded(id: string, peer: string) {
  set((s) => {
    const r = s.packets[id]
    if (!r || r.forwardedTo.includes(peer)) return {}
    return { packets: { ...s.packets, [id]: { ...r, forwardedTo: [...r.forwardedTo, peer] } } }
  })
}

function onNewNeighbour(peerId: string) {
  // Store-and-forward: anything still in flight goes to a newly met neighbour.
  for (const r of Object.values(state.packets)) {
    if (r.status === 'carrying' && r.packet.ttl > 0 && r.receivedFrom !== peerId && !r.forwardedTo.includes(peerId)) {
      forward(r.packet.id, [peerId])
    }
    if (r.receipt && r.receipt.status === 'confirmed' && Date.now() - r.firstSeen < 86_400_000) floodReceipt(r.receipt, peerId)

  }
}

function forward(id: string, to?: string[]) {
  const r = state.packets[id]
  if (!r || r.packet.ttl <= 0) return
  const targets = (to ?? state.peers.map((p) => p.id)).filter(
    (p) => p !== r.receivedFrom && !r.forwardedTo.includes(p),
  )
  for (const p of targets) {
    transport?.send(p, { t: 'packet', packet: r.packet })
    markForwarded(id, p)
    log(`Relayed ${id.slice(0, 6)}… to a nearby phone`)
  }
}

async function handleFrame(f: { from: string; fromName?: string; body: any }) {
  const b = f.body ?? {}
  if (b.t === 'hello') {
    set((s) => ({
      peers: s.peers.map((p) =>
        p.id === f.from ? { ...p, name: String(b.name ?? p.name).slice(0, 24), receiving: !!b.receiving, online: !!b.online, seen: Date.now() } : p,
      ),
    }))
    return
  }
  if (b.t === 'offer') return onOffer(f.from, f.fromName ?? 'Someone', b)
  if (b.t === 'pocket') return onPocketAnnounce(f.from, b)
  if (b.t === 'join') return void onJoin(f.from, b).catch((e) => log(`Join failed: ${e?.message ?? e}`))
  if (b.t === 'join-fail') return onJoinFail(b)
  if (b.t === 'accept' || b.t === 'decline') return onAnswer(f.from, b)
  if (b.t === 'packet') return void acceptPacket(b.packet as Packet, { id: f.from, name: f.fromName ?? f.from })
  if (b.t === 'receipt') return void acceptReceipt(b.receipt as Receipt, f.from)
}

/** Verify, store, adopt fresher prices, then submit (online) or forward (offline). */
export function acceptPacket(raw: Packet, from: { id: string; name: string }) {
  if (raw?.v !== PACKET_VERSION) {
    log('Dropped an envelope from an older app version')
    return { ok: false as const, error: 'unsupported packet version (update the app)' }
  }
  const incoming = sanitizePacket(raw) // keep only fields a relay may see and forward
  const v = verifyPacket(incoming)
  if (!v.ok) {
    log(`Dropped an invalid packet: ${v.errors[0]}`)
    return { ok: false as const, error: v.errors[0] }
  }
  const packet: Packet = { ...incoming }
  if (packet.latestQuote && !v.latest) delete packet.latestQuote // bad latestQuote: strip, keep the money
  // Prices travel with the money: adopt a fresher quote carried by the packet.
  const carried = v.latest ?? v.snapshot
  if (carried && (!state.passport || carried.fetchedAt > state.passport.fetchedAt) && !state.online) {
    // Only the mini (one token) is carried; keep it as a partial passport for display.
    const signed = (v.latest ? packet.latestQuote : packet.priceSnapshot) as Signed
    set({ passport: mergeMini(signed, carried, 'a nearby phone') })
  }
  const existing = state.packets[packet.id]
  if (existing) {
    if (existing.receipt && from.id !== 'link') sendReceipt(existing.receipt, from.id) // they missed it
    return { ok: true as const, id: packet.id, duplicate: true }
  }
  const isMine = !!state.wallet && paysOwner(v.gift!.transfer, state.wallet)
  const payout = parsePayoutMsg(v.gift?.memo?.msg)
  const pocketTag: Pick<PacketRecord, 'pocket' | 'pocketKind'> =
    isMine && payout && v.gift?.payer && state.myJoins[v.gift.payer]
      ? { pocket: v.gift.payer, pocketKind: 'payout' }
      : Object.values(state.pockets).find((pk) => paysOwner(v.gift!.transfer, pk.id))
        ? { pocket: Object.values(state.pockets).find((pk) => paysOwner(v.gift!.transfer, pk.id))!.id, pocketKind: 'chip' }
        : {}
  const myTok = hopToken(rnd)
  packet.hopPath = [...packet.hopPath, { tok: myTok, online: state.online, at: now() }]
  if (state.online && state.passport) {
    const mini = state.passport.signed.minis?.[packet.meta.symbol ?? '']
    const lv = mini ? verifyPassport(mini) : null
    if (mini && lv?.ok && lv.passport.fetchedAt > (v.latest?.fetchedAt ?? v.snapshot!.fetchedAt)) packet.latestQuote = mini
  }
  if (!isMine) packet.ttl = packet.ttl - 1
  set((s) => ({
    packets: {
      ...s.packets,
      [packet.id]: { packet, role: isMine ? 'receiver' : 'relay', status: 'carrying', receivedFrom: from.id, forwardedTo: [], firstSeen: Date.now(), myTok, ...pocketTag },
    },
  }))
  markDoubleSigned()
  evictRelays()
  log(isMine ? `A red envelope for you from ${packet.meta.from?.name ?? 'someone'}!` : `Carrying an envelope ${packet.id.slice(0, 6)}… for someone nearby`)
  if (state.online) submit(packet.id)
  else forward(packet.id)
  return { ok: true as const, id: packet.id, duplicate: false }
}

/** Keep at most MAX_RELAY_PACKETS strangers' packets; the oldest relay ones go first (never this phone's own). */
function evictRelays() {
  const drop = new Set(relayEvictions(Object.values(state.packets).map((r) => ({ id: r.packet.id, role: r.role, firstSeen: r.firstSeen }))))
  if (!drop.size) return
  set((s) => ({ packets: Object.fromEntries(Object.entries(s.packets).filter(([id]) => !drop.has(id))) }))
}

/** Flag every held packet that shares a durable nonce with another, differently signed packet. */
function markDoubleSigned() {
  const recs = Object.values(state.packets)
  const held = recs.map((r) => {
    try {
      const g = inspectGiftTx(r.packet.signedTx)
      return { id: r.packet.id, nonceAccount: g.nonceAccount, nonceValue: g.nonceValue }
    } catch {
      return { id: r.packet.id, nonceAccount: null, nonceValue: '' }
    }
  })
  const bad = doubleSigned(held)
  const fresh = recs.filter((r) => bad.has(r.packet.id) && !r.doubleSigned)
  if (!fresh.length) return
  log(`Warning: ${bad.size} envelopes reuse the same single-use nonce (double-signed); only one can settle`)
  set((s) => {
    const packets = { ...s.packets }
    for (const r of fresh) packets[r.packet.id] = { ...packets[r.packet.id], doubleSigned: true }
    return { packets }
  })
}

function mergeMini(signed: Signed, data: any, via: string): PassportState {
  // Keep our full passport's minis, replacing the one token the packet brought fresher.
  const base = state.passport?.signed
  const sym = data.tokens?.[0]?.symbol
  const minis = { ...(base?.minis ?? {}), ...(sym ? { [sym]: signed } : {}) }
  return {
    signed: { ...(base ?? signed), minis },
    fetchedAt: data.fetchedAt,
    source: 'mesh',
    via,
    receivedAt: Date.now(),
  }
}

// ---------------------------------------------------------------- settlement
const submitting = new Set<string>()
function submitPending() {
  for (const r of Object.values(state.packets)) if (r.status === 'carrying') submit(r.packet.id)
}

async function submit(id: string) {
  if (submitting.has(id)) return
  const r = state.packets[id]
  if (!r || r.status === 'confirmed') return
  submitting.add(id)
  patchRecord(id, { status: 'submitting' })
  try {
    // Attach a fresh CoinGecko quote for the settlement receipt (never touches signedTx).
    const fresh = await fetchPassport()
    const mini = fresh?.signed.minis?.[r.packet.meta.symbol ?? '']
    const cluster: Cluster = r.packet.cluster ?? 'devnet'
    const connection = connectionFor(cluster)
    const raw = Buffer.from(r.packet.signedTx, 'base64')
    let signature = inspectGiftTx(r.packet.signedTx).signature
    let err: string | undefined
    try {
      signature = await connection.sendRawTransaction(raw, { skipPreflight: false, maxRetries: 5 })
    } catch (e: any) {
      const msg = String(e?.message ?? e)
      if (!/already been processed|AlreadyProcessed/i.test(msg)) err = msg.split('\n')[0]
    }
    let slot: number | null = null
    let status: Receipt['status'] = 'failed'
    for (let i = 0; i < 40; i++) {
      const st = (await connection.getSignatureStatuses([signature], { searchTransactionHistory: true })).value[0]
      if (st && (st.confirmationStatus === 'confirmed' || st.confirmationStatus === 'finalized')) {
        slot = st.slot
        status = st.err ? 'failed' : 'confirmed'
        if (st.err) err = JSON.stringify(st.err)
        break
      }
      if (err && i > 3) break
      await new Promise((res) => setTimeout(res, 1500))
    }
    if (slot == null && !err) {
      log(`Not confirmed yet, will retry ${id.slice(0, 6)}…`)
      return // no chain record: stay in the queue (finally puts it back to 'carrying')
    }
    const info = inspectGiftTx(r.packet.signedTx)
    const latest = mini ? verifyPassport(mini) : null
    const settleValue = latest?.ok ? giftValue(info, latest.passport) : null
    const receipt: Receipt = {
      id,
      signature,
      slot,
      status,
      err: status === 'confirmed' ? undefined : err,
      route: state.packets[id].packet.hopPath.map((h) => ({ tok: h.tok, online: h.online })),
      at: now(),
      valueAtTap: tapValue(r.packet),
      valueAtSettlement: settleValue
        ? { usd: Math.round(settleValue.usd * 100) / 100, rate: settleValue.entry.priceUsd, fetchedAt: settleValue.fetchedAt }
        : null,
      latestQuote: mini ?? null,
      attestation: slot != null ? await fetchAttestation(cluster, signature) : null,
    }
    log(status === 'confirmed' ? `Settled ${id.slice(0, 6)}… on ${clusterLabel(cluster)} (slot ${slot})` : `Submit failed: ${receipt.err}`)
    patchRecord(id, { settledHere: true })
    acceptReceipt(receipt, SELF)
  } finally {
    submitting.delete(id)
    if (state.packets[id]?.status === 'submitting') patchRecord(id, { status: 'carrying' })
  }
}

function patchRecord(id: string, patch: Partial<PacketRecord>) {
  set((s) => (s.packets[id] ? { packets: { ...s.packets, [id]: { ...s.packets[id], ...patch } } } : {}))
}

/** Value at the tap = amount x the signed snapshot's rate (the memo's USD label is only the sender's claim). */
function tapValue(packet: Packet) {
  const v = verifyPacket(packet)
  const g = v.snapshot ? giftValue(v.gift, v.snapshot) : null
  return { usd: g ? Math.round(g.usd * 100) / 100 : 0, rate: g?.entry.priceUsd ?? 0, fetchedAt: v.snapshot?.fetchedAt ?? 0 }
}

/** Ask the API to look the signature up and sign what it saw (a few tries: its RPC may lag ours). */
async function fetchAttestation(cluster: Cluster, signature: string): Promise<Signed | null> {
  for (let i = 0; i < 4; i++) {
    try {
      const res = await fetch(`${state.settings.proxyUrl}/api/receipt/${cluster}/${signature}`)
      if (res.ok) {
        const att = (await res.json()) as Signed
        if (verifyAttestation(att, { signature, cluster }).ok) return att
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 1500))
  }
  return null
}

/** Marks receipts this phone produced itself. Never equal to any radio id (those are hex), so a peer can't fake it. */
const SELF = '#self'
const receiptDelivered = new Set<string>()
function sendReceipt(receipt: Receipt, to: string) {
  transport?.send(to, { t: 'receipt', receipt })
  receiptDelivered.add(`${receipt.id}:${to}`)
}

/** Receipts travel back along the remembered route: each hop hands it to the hop before it. */
function acceptReceipt(incoming: Receipt, from: string) {
  const r = state.packets[incoming.id]
  if (r?.receipt) return // already verified: nothing a radio message says can change it
  if (!r) return
  const cluster: Cluster = r.packet.cluster ?? 'devnet'
  const trust = receiptTrust(incoming, { signature: r.packet.id, cluster }, from === SELF ? 'self' : 'radio')
  if (trust.level === 'hint') {
    if (incoming.status === 'confirmed' && !r.hint) log('A nearby phone says an envelope settled (not verified yet)')
    patchRecord(incoming.id, { hint: incoming })
    return // unverified: not stored as the receipt, not forwarded, the packet stays submittable
  }
  // Verified: the status and slot come from the proof (or this phone's own chain check), not the radio message.
  const receipt: Receipt = { ...incoming, status: trust.status, slot: trust.slot, err: trust.err }
  {
    patchRecord(receipt.id, { receipt, hint: undefined, status: receipt.status === 'confirmed' ? 'confirmed' : 'failed' })
    if (r.role === 'giver') {
      refreshNonces().catch(() => {})
      log(receipt.status === 'confirmed' ? `Receipt: your gift to ${r.toName ?? 'them'} landed (settled by a nearby phone)` : `Receipt: gift failed (${receipt.err})`)
    } else if (from !== SELF) {
      log(`Receipt for ${receipt.id.slice(0, 6)}… passing back`)
    }
  }
  floodReceipt(receipt)
  if (state.online && r?.role === 'giver') refreshBalances().catch(() => {})
}

/**
 * Verified receipts spread to every neighbour once (they carry an API proof, so nobody has to trust the sender).
 * Phones that hold the packet keep it; the others ignore it. No route of names or ids is needed.
 */
function floodReceipt(receipt: Receipt, only?: string) {
  for (const p of state.peers) {
    if (only && p.id !== only) continue
    if (!receiptDelivered.has(`${receipt.id}:${p.id}`)) sendReceipt(receipt, p.id)
  }
}

// ---------------------------------------------------------------- receiver-confirm handshake
// The giver never signs for a wallet it learned from a broadcast: it sends an offer to one phone, that phone's
// person accepts on their own screen (seeing their own 3-emoji code), and only the accept carries the wallet.
const pendingOffers = new Map<string, { peer: string; resolve: (v: { wallet: string; name: string }) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>()

export function sendOffer(peerId: string, usd: number, symbol: string): Promise<{ wallet: string; name: string }> {
  if (!transport) return Promise.reject(new Error('Radio is off'))
  const offerId = randomId() + randomId()
  transport.send(peerId, { t: 'offer', offerId, usd, symbol, name: displayName() })
  log(`Asked a nearby phone to accept $${usd} ${symbol}`)
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingOffers.delete(offerId)
      reject(new Error('No answer from that phone'))
    }, 60_000)
    pendingOffers.set(offerId, { peer: peerId, resolve, reject, timer })
  })
}

export function cancelOffers() {
  for (const [id, p] of pendingOffers) {
    clearTimeout(p.timer)
    p.reject(new Error('Cancelled'))
    pendingOffers.delete(id)
  }
}

function onOffer(from: string, fromName: string, b: any) {
  const offerId = String(b.offerId ?? '').slice(0, 40)
  const usd = Number(b.usd)
  if (!offerId || !(usd > 0)) return
  if (!state.receiving || !state.wallet) return void transport?.send(from, { t: 'decline', offerId })
  const offer: Offer = { offerId, from, fromName: String(b.name ?? fromName).slice(0, 24), usd, symbol: String(b.symbol ?? '').slice(0, 10), at: Date.now() }
  set((s) => ({ offers: [...s.offers.filter((o) => o.from !== from), offer].slice(-3) }))
  log(`${offer.fromName} wants to give you $${usd} ${offer.symbol}`)
  setReceiving(true) // keep visible while the person decides (restarts the 2-minute window)
}

function onAnswer(from: string, b: any) {
  const p = pendingOffers.get(String(b.offerId))
  if (!p || p.peer !== from) return log(`Ignored an answer to an unknown offer`) // answers only count from the phone we asked
  clearTimeout(p.timer)
  pendingOffers.delete(String(b.offerId))
  if (b.t === 'decline') return p.reject(new Error('They did not accept'))
  try {
    const wallet = new PublicKey(String(b.wallet)).toBase58()
    p.resolve({ wallet, name: state.peers.find((x) => x.id === from)?.name ?? 'them' })
  } catch {
    p.reject(new Error('That phone sent an invalid wallet'))
  }
}

/** The receiver's answer to an offer: accepting sends this phone's wallet to that one phone only. */
export function answerOffer(offerId: string, accept: boolean) {
  const o = state.offers.find((x) => x.offerId === offerId)
  if (!o) return
  set((s) => ({ offers: s.offers.filter((x) => x.offerId !== offerId) }))
  const there = state.peers.some((p) => p.id === o.from)
  if (accept && state.wallet) transport?.send(o.from, { t: 'accept', offerId, wallet: state.wallet })
  else transport?.send(o.from, { t: 'decline', offerId })
  log(`${accept ? 'Accepted' : 'Declined'} ${o.fromName}'s offer${there ? '' : ' (their phone is out of range)'}`)
}

// ---------------------------------------------------------------- lucky pockets
const POCKET_KEY = (id: string) => `redpocket.pocket.${id}`
const SECURE: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }
const pocketKeys = new Map<string, { kp: Keypair; seed: string }>()

async function pocketSecret(id: string) {
  const hit = pocketKeys.get(id)
  if (hit) return hit
  const raw = await SecureStore.getItemAsync(POCKET_KEY(id), SECURE)
  if (!raw) throw new Error('The pocket key is missing on this phone')
  const j = JSON.parse(raw)
  const v = { kp: Keypair.fromSecretKey(bs58.decode(j.secret)), seed: String(j.seed) }
  pocketKeys.set(id, v)
  return v
}

export type PocketPlan = {
  tx: VersionedTransaction
  kp: Keypair
  seed: string
  pocket: Omit<HostPocket, 'setupSig'>
  lastValidBlockHeight: number
}

/** Start a lucky pocket (needs internet once): fund an ephemeral pocket key and hand it N durable nonces. */
export async function preparePocket(input: { usd: number; symbol: string; n: number; split: Split }): Promise<PocketPlan> {
  if (!state.wallet) throw new Error('Connect your wallet first')
  if (!state.online) throw new Error('Starting a pocket needs internet once. Sharing it works offline.')
  if (!(input.n >= 2 && input.n <= POCKET_MAX_PEOPLE)) throw new Error(`2 to ${POCKET_MAX_PEOPLE} people`)
  if (!(input.usd > 0 && input.usd <= POCKET_MAX_USD)) throw new Error(`Pockets hold up to $${POCKET_MAX_USD}`)
  await refreshOnline().catch(() => {})
  const token = GIFT_TOKENS.find((t) => t.symbol === input.symbol)
  const mini = state.passport?.signed.minis?.[input.symbol]
  if (!token || !mini) throw new Error('No CoinGecko price for that coin yet')
  const entry = JSON.parse(mini.body).tokens[0]
  const cluster = state.settings.cluster
  const mint = clusterMint(token, cluster)
  const totalRaw = BigInt(Math.floor((input.usd / entry.priceUsd) * 10 ** token.decimals))
  const have = BigInt(state.balances[mint] ?? '0')
  if (totalRaw > have) throw new Error(`Not enough ${token.symbol} in this wallet`)
  const free = myNonces().filter((n) => n.state === 'ready' && n.value)
  if (free.length < input.n) throw new Error(`You need ${input.n} offline envelopes (you have ${free.length}). Top up the kit first.`)
  const seed = newSeed(rnd)
  const shares = splitShares(totalRaw, input.n, input.split, seed)
  const maxUsd = (Number(shares.reduce((a, b) => (b > a ? b : a))) / 10 ** token.decimals) * entry.priceUsd
  if (maxUsd > OFFLINE_CAP_USD) throw new Error(`The luckiest share would be over $${OFFLINE_CAP_USD}. Lower the total or add people.`)
  const kp = Keypair.generate()
  const nonces = free.slice(0, input.n).map((n) => ({ account: n.account, value: n.value! }))
  const commit = commitOf(seed)
  const { blockhash, lastValidBlockHeight } = await connectionFor(cluster).getLatestBlockhash('confirmed')
  const tx = buildPocketSetupTx({
    host: state.wallet,
    pocket: kp.publicKey.toBase58(),
    mint,
    decimals: token.decimals,
    totalRaw,
    n: input.n,
    nonces: nonces.map((n) => n.account),
    memo: setupMemo({ n: input.n, split: input.split, commit }),
    blockhash,
  })
  return {
    tx,
    kp,
    seed,
    lastValidBlockHeight,
    pocket: {
      id: kp.publicKey.toBase58(),
      cluster,
      symbol: token.symbol,
      mint,
      decimals: token.decimals,
      totalRaw: String(totalRaw),
      totalUsd: input.usd,
      n: input.n,
      split: input.split,
      commit,
      shares: shares.map(String),
      nonces,
      claims: [],
      status: 'live',
      createdAt: Date.now(),
    },
  }
}

export async function finishPocket(signed: { serialize(): Uint8Array }, plan: PocketPlan) {
  // Keep the key safe BEFORE any money moves to it.
  await SecureStore.setItemAsync(POCKET_KEY(plan.pocket.id), JSON.stringify({ secret: bs58.encode(plan.kp.secretKey), seed: plan.seed }), SECURE)
  pocketKeys.set(plan.pocket.id, { kp: plan.kp, seed: plan.seed })
  const sig = await sendSigned(signed, plan.pocket.cluster, plan.lastValidBlockHeight)
  const handed = new Set(plan.pocket.nonces.map((n) => n.account))
  set((s) => ({
    pockets: { ...s.pockets, [plan.pocket.id]: { ...plan.pocket, setupSig: sig } },
    nonces: s.nonces.filter((n) => !handed.has(n.account)),
  }))
  refreshOnline().catch(() => {})
  log(`Lucky pocket ready: ${plan.pocket.n} shares of $${plan.pocket.totalUsd} ${plan.pocket.symbol} (setup ${sig.slice(0, 8)}…)`)
  announcePockets()
  return plan.pocket.id
}

function announcePockets() {
  if (!transport) return
  for (const pk of Object.values(state.pockets)) {
    if (pk.status !== 'live' || pk.cluster !== state.settings.cluster) continue
    transport.broadcast({
      t: 'pocket',
      id: pk.id,
      host: displayName(),
      symbol: pk.symbol,
      totalUsd: pk.totalUsd,
      n: pk.n,
      split: pk.split,
      claims: pk.claims.map((c) => ({ name: c.name, usd: c.usd })),
    })
  }
}

function onPocketAnnounce(from: string, b: any) {
  let id: string
  try {
    id = new PublicKey(String(b.id)).toBase58()
  } catch {
    return
  }
  if (state.pockets[id]) return // our own
  const n = Math.min(POCKET_MAX_PEOPLE, Math.max(1, Number(b.n) || 0))
  const claims = (Array.isArray(b.claims) ? b.claims : []).slice(0, n).map((c: any) => ({ name: String(c?.name ?? '?').slice(0, 24), usd: Math.max(0, Number(c?.usd) || 0) }))
  const np: NearbyPocket = {
    id,
    from,
    host: String(b.host ?? 'Someone').slice(0, 24),
    symbol: String(b.symbol ?? '').slice(0, 10),
    totalUsd: Math.max(0, Number(b.totalUsd) || 0),
    n,
    split: b.split === 'equal' ? 'equal' : 'lucky',
    claims,
    at: Date.now(),
  }
  set((s) => ({ nearbyPockets: { ...s.nearbyPockets, [id]: np } }))
  // A join can be lost (the host's radio restarted, a link dropped): ask again until the share arrives.
  const j = state.myJoins[id]
  const got = Object.values(state.packets).some((r) => r.pocket === id && r.pocketKind === 'payout')
  if (j && !j.error && !got && Date.now() - j.at > 4000 && state.wallet) {
    set((s) => ({ myJoins: { ...s.myJoins, [id]: { ...j, at: Date.now() } } }))
    transport?.send(from, { t: 'join', id, wallet: state.wallet, name: displayName(), entropy: j.entropy })
  }
}

/** Joiner: ask the host's phone for a share. The wallet goes to that one phone only. */
export function joinPocket(id: string) {
  const np = state.nearbyPockets[id]
  if (!np) throw new Error('That pocket is out of range')
  if (!state.wallet) throw new Error('Connect your wallet first')
  if (!transport) throw new Error('Radio is off')
  const prev = state.myJoins[id]
  const entropy = prev?.entropy ?? newEntropy(rnd)
  set((s) => ({ myJoins: { ...s.myJoins, [id]: { entropy, at: Date.now() } } }))
  transport.send(np.from, { t: 'join', id, wallet: state.wallet, name: displayName(), entropy })
  log(`Asked to join ${np.host}'s lucky pocket`)
}

function onJoinFail(b: any) {
  const id = String(b.id ?? '')
  if (!state.myJoins[id]) return
  set((s) => ({ myJoins: { ...s.myJoins, [id]: { ...s.myJoins[id], error: String(b.reason ?? 'Could not join').slice(0, 80) } } }))
}

/** Host: give the next share to a joiner, signed by the pocket key (no wallet prompt). */
type JoinAsk = { wallet: string; name: string; entropy: string }

/**
 * Host: give the next share of a pocket to a joiner, signed by the pocket key (no wallet prompt). Used for joiners
 * nearby (over Nearby) and for invite-link claims (fetched from the API while online). Returns the payout packet, or
 * an error string the joiner can be shown.
 */
async function payShare(id: string, ask: JoinAsk, via: 'nearby' | 'link'): Promise<{ packet: Packet; fresh: boolean } | string> {
  const pk = state.pockets[id]
  if (!pk || pk.status !== 'live') return 'This pocket has ended'
  let wallet: string
  try {
    wallet = new PublicKey(String(ask.wallet)).toBase58()
  } catch {
    return 'Invalid wallet'
  }
  if (!isHex(ask.entropy, 8)) return 'Invalid join'
  const existing = pk.claims.find((c) => c.wallet === wallet)
  if (existing) {
    const r = state.packets[existing.packetId]
    return r ? { packet: r.packet, fresh: false } : 'Already opened'
  }
  if (wallet === state.wallet || wallet === pk.id) return 'That is your own pocket'
  if (!pk.shares.length || !pk.nonces.length) return 'This pocket is empty'
  const mini = state.passport?.signed.minis?.[pk.symbol]
  if (!mini) return 'No price on the host phone'
  const entry = JSON.parse(mini.body).tokens[0]
  const { kp, seed } = await pocketSecret(pk.id)
  const live = state.pockets[pk.id] // re-read after the await
  if (!live.shares.length || !live.nonces.length) return 'This pocket is empty'
  const again = live.claims.find((c) => c.wallet === wallet)
  if (again) return { packet: state.packets[again.packetId].packet, fresh: false }
  const k = live.claims.length
  const idx = pickIndex(seed, ask.entropy, k, live.shares.length)
  const amountRaw = BigInt(live.shares[idx])
  const nonce = live.nonces[0]
  const usd = Math.round((Number(amountRaw) / 10 ** live.decimals) * entry.priceUsd * 100) / 100
  const tx = buildGiftTx({
    from: pk.id,
    to: wallet,
    mint: live.mint,
    decimals: live.decimals,
    amountRaw,
    nonceAccount: nonce.account,
    nonceValue: nonce.value,
    memo: giftMemo({ usd, rate: entry.priceUsd, snap: snapshotHash(mini), msg: payoutMsg(k + 1, live.n, ask.entropy) }),
  })
  tx.sign([kp])
  const packet = makePacket({ signedTx: Buffer.from(tx.serialize()).toString('base64'), priceSnapshot: mini, from: { name: displayName() }, symbol: live.symbol, cluster: live.cluster })
  const myTok = hopToken(rnd)
  packet.hopPath = [{ tok: myTok, online: state.online, at: now() }]
  const name = String(ask.name ?? 'Someone').slice(0, 24) || 'Someone'
  set((s) => {
    const cur = s.pockets[pk.id]
    const shares = [...cur.shares]
    shares.splice(idx, 1)
    return {
      pockets: {
        ...s.pockets,
        [pk.id]: {
          ...cur,
          shares,
          nonces: cur.nonces.slice(1),
          claims: [...cur.claims, { packetId: packet.id, name, wallet, amountRaw: String(amountRaw), usd, entropy: ask.entropy, nonce: nonce.account, at: Date.now(), via }],
        },
      },
      packets: { ...s.packets, [packet.id]: { packet, role: 'giver', status: 'carrying', forwardedTo: [], firstSeen: Date.now(), myTok, toName: name, pocket: pk.id, pocketKind: 'payout' } },
    }
  })
  log(`${name} opened a share of your lucky pocket ($${usd.toFixed(2)}${via === 'link' ? ', invite link' : ''})`)
  announcePockets()
  if (state.online) submit(packet.id)
  return { packet, fresh: true }
}

async function onJoin(from: string, b: any) {
  const pk = state.pockets[String(b.id)]
  if (!pk || pk.status !== 'live') return
  const res = await payShare(pk.id, { wallet: String(b.wallet), name: String(b.name ?? ''), entropy: String(b.entropy ?? '') }, 'nearby')
  if (typeof res === 'string') return void transport?.send(from, { t: 'join-fail', id: pk.id, reason: res })
  transport?.send(from, { t: 'packet', packet: res.packet })
  if (res.fresh) markForwarded(res.packet.id, from)
  forward(res.packet.id) // also hand it to every other neighbour: if the direct link drops, it reaches the joiner through the mesh
}

// ---------------------------------------------------------------- invite links (need internet)
/** Public URL people open from a chat. The API serves the landing page at /p/<id> (EXPO_PUBLIC_LINK_BASE overrides). */
export const pocketLink = (id: string) => `${(process.env.EXPO_PUBLIC_LINK_BASE || state.settings.proxyUrl).replace(/\/$/, '')}/p/${id}`

async function pocketSign(id: string, msg: string) {
  const { kp } = await pocketSecret(id)
  return Buffer.from(ed25519.sign(new TextEncoder().encode(msg), kp.secretKey.slice(0, 32))).toString('hex')
}

async function api(path: string, body?: unknown) {
  const res = await fetch(`${state.settings.proxyUrl}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', 'x-device': await deviceId() },
    body: body ? JSON.stringify(body) : undefined,
  })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(j?.error ?? `HTTP ${res.status}`)
  return j
}

let device: string | null = null
async function deviceId() {
  if (device) return device
  const k = 'redpocket.device.v1'
  device = await SecureStore.getItemAsync(k).catch(() => null)
  if (!device) {
    device = Buffer.from(rnd(16)).toString('hex')
    await SecureStore.setItemAsync(k, device).catch(() => {})
  }
  return device
}

/** Host: publish the pocket so an invite link works (online). Idempotent. */
export async function linkPocket(id: string) {
  const pk = state.pockets[id]
  if (!pk) throw new Error('Unknown pocket')
  if (pk.status !== 'live') throw new Error('This pocket has ended')
  if (!state.online) throw new Error('Invite links need internet')
  const ts = Math.floor(Date.now() / 1000)
  const taken = pk.claims.filter((c) => c.via !== 'link').length
  const pub = await api('/api/pocket', {
    id, cluster: pk.cluster, host: displayName(), symbol: pk.symbol, totalUsd: pk.totalUsd, n: pk.n, split: pk.split, taken, ts,
    sig: await pocketSign(id, `redpocket:pocket-register:v1:${id}:${pk.cluster}:${pk.n}:${ts}`),
  })
  set((s) => ({ pockets: { ...s.pockets, [id]: { ...s.pockets[id], link: true } } }))
  hostPoll().catch(() => {})
  return pub as { slotsLeft: number; n: number }
}

let polling = false
/** Host phone, online: report payouts and pay queued invite-link claims. Runs every few seconds. */
async function hostPoll() {
  if (polling || !state.online) return
  polling = true
  try {
    for (const pk of Object.values(state.pockets)) {
      if (!pk.link || pk.cluster !== state.settings.cluster || (pk.status === 'ended' && pk.linkClosed)) continue
      const ts = Math.floor(Date.now() / 1000)
      const paid = pk.claims
        .filter((c) => c.via === 'link' && !c.reported)
        .map((c) => ({ wallet: c.wallet, usd: c.usd, sig: bs58.encode(VersionedTransaction.deserialize(Buffer.from(state.packets[c.packetId].packet.signedTx, 'base64')).signatures[0]) }))
      const res = await api(`/api/pocket/${pk.id}/host`, {
        ts, sig: await pocketSign(pk.id, `redpocket:pocket-host:v1:${pk.id}:${ts}`),
        taken: pk.claims.filter((c) => c.via !== 'link').length, open: pk.status === 'live', paid, refused: [],
      })
      const done = new Set(paid.map((p) => p.wallet))
      set((s) => ({
        pockets: {
          ...s.pockets,
          [pk.id]: { ...s.pockets[pk.id], linkClosed: s.pockets[pk.id].status === 'ended', claims: s.pockets[pk.id].claims.map((c) => (done.has(c.wallet) ? { ...c, reported: true } : c)) },
        },
      }))
      const refused: { wallet: string; reason: string }[] = []
      for (const q of (res.queued ?? []) as JoinAsk[]) {
        if (state.pockets[pk.id].status !== 'live') break
        const r = await payShare(pk.id, q, 'link')
        if (typeof r === 'string') refused.push({ wallet: q.wallet, reason: r })
      }
      if (refused.length) {
        const ts2 = Math.floor(Date.now() / 1000)
        await api(`/api/pocket/${pk.id}/host`, { ts: ts2, sig: await pocketSign(pk.id, `redpocket:pocket-host:v1:${pk.id}:${ts2}`), taken: pk.claims.filter((c) => c.via !== 'link').length, open: true, paid: [], refused })
      }
    }
  } finally {
    polling = false
  }
}

/** Joiner via link (online): the public view of a pocket. */
export async function fetchLinkPocket(id: string) {
  return (await api(`/api/pocket/${id}`)) as LinkPocket
}
export type LinkPocket = { id: string; cluster: Cluster; host: string; symbol: string; totalUsd: number; n: number; split: Split; slotsLeft: number; open: boolean; hostOnline: boolean; claims: { name: string; status: string; usd?: number }[] }
export type LinkClaim = { wallet: string; slot: number; status: 'queued' | 'paid' | 'refused'; sig?: string; usd?: number; reason?: string }

export async function claimLinkPocket(id: string): Promise<LinkClaim> {
  if (!state.wallet) throw new Error('Connect your wallet first')
  const entropy = state.myJoins[id]?.entropy ?? newEntropy(rnd)
  set((s) => ({ myJoins: { ...s.myJoins, [id]: { entropy, at: Date.now() } } }))
  return (await api(`/api/pocket/${id}/claim`, { wallet: state.wallet, name: displayName(), entropy })) as LinkClaim
}
export async function linkClaimStatus(id: string): Promise<LinkClaim | null> {
  if (!state.wallet) return null
  try {
    return (await api(`/api/pocket/${id}/claim/${state.wallet}`)) as LinkClaim
  } catch {
    return null
  }
}
/** Checks a payout signature on chain (API attestation or this phone's own RPC check). */
export async function payoutSettled(cluster: Cluster, sig: string) {
  return !!(await fetchAttestation(cluster, sig))
}

/** Host: end the pocket (needs internet). Returns what is not needed by unsettled payouts and reveals the seed. */
export async function endPocket(id: string) {
  const pk = state.pockets[id]
  if (!pk) throw new Error('Unknown pocket')
  if (!state.online || !state.wallet) throw new Error('Ending a pocket needs internet')
  const { kp, seed } = await pocketSecret(id)
  const connection = connectionFor(pk.cluster)
  const pending = pk.claims.filter((c) => state.packets[c.packetId]?.receipt?.status !== 'confirmed')
  const keepRaw = pending.reduce((a, c) => a + BigInt(c.amountRaw), 0n)
  const native = pk.mint === 'native'
  const settledNonces = pk.claims.filter((c) => !pending.includes(c)).map((c) => c.nonce)
  const freeAddrs = [...pk.nonces.map((n) => n.account), ...settledNonces]
  const infos = freeAddrs.length ? await connection.getMultipleAccountsInfo(freeAddrs.map((a) => new PublicKey(a))) : []
  const freeNonces = freeAddrs.map((a, i) => ({ address: a, lamports: infos[i]?.lamports ?? 0 })).filter((n) => n.lamports > 0)
  const lamports = BigInt(await connection.getBalance(kp.publicKey))
  let tokenBal = 0n
  if (!native) {
    const ata = getAssociatedTokenAddressSync(new PublicKey(pk.mint), kp.publicKey, true)
    const bal = await connection.getTokenAccountBalance(ata).catch(() => null)
    tokenBal = BigInt(bal?.value.amount ?? '0')
  }
  const refundRaw = native ? 0n : tokenBal > keepRaw ? tokenBal - keepRaw : 0n
  const closeTokenAccount = !native && keepRaw === 0n
  // lamports the pocket must keep: pending payouts (fee + the joiner's token account rent), rent-exemption, this fee
  const keepLamports = pending.length ? BigInt(pending.length) * 2_044_280n + 890_880n + (native ? keepRaw : 0n) : 0n
  const refundLamports = lamports - keepLamports - 5_000n > 0n ? lamports - keepLamports - 5_000n : 0n
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed')
  const tx = buildPocketEndTx({
    host: state.wallet,
    pocket: id,
    mint: pk.mint,
    decimals: pk.decimals,
    refundRaw,
    closeTokenAccount,
    freeNonces,
    refundLamports,
    memo: endMemo(seed),
    blockhash,
  })
  tx.sign([kp])
  const sig = await sendSigned(tx, pk.cluster, lastValidBlockHeight)
  set((s) => ({ pockets: { ...s.pockets, [id]: { ...s.pockets[id], status: 'ended', endSig: sig, nonces: [] } } }))
  refreshOnline().catch(() => {})
  log(`Pocket ended: the rest went back to your wallet, seed revealed (${sig.slice(0, 8)}…)${pending.length ? `; ${pending.length} payouts still on their way` : ''}`)
  return sig
}

/** Joiner: chip in. An ordinary gift from this wallet to the pocket address ("Goes to Lan's pocket"). */
export function chipInTarget(id: string) {
  const np = state.nearbyPockets[id]
  if (!np) throw new Error('That pocket is out of range')
  return { peerId: np.from, name: `${np.host}'s pocket`, wallet: id }
}

export function markOpened(id: string) {
  patchRecord(id, { opened: true })
}

export function tokenAta(owner: string, mint: string) {
  return getAssociatedTokenAddressSync(new PublicKey(mint), new PublicKey(owner), true).toBase58()
}

/** Clears local history. Nonce accounts are kept: they hold the wallet's rent and can still be closed for a refund. */
export function resetLocalData() {
  set({ packets: {}, log: [], balances: {}, passport: null })
}

/** Base58 address of an MWA account; cached authorizations may hold a string or a PublicKey. */
export function addressOf(account: { address?: unknown; publicKey?: unknown } | null | undefined): string | null {
  const a: any = account?.address ?? account?.publicKey
  if (!a) return null
  if (typeof a === 'string') return a
  if (typeof a.toBase58 === 'function') return a.toBase58()
  try {
    return new PublicKey(a).toBase58()
  } catch {
    return null
  }
}
