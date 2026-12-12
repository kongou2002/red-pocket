// Red Pocket engine: offline kit (nonces, balances, price passport), the relay mesh, settlement, receipts.
// UI components subscribe with useEngine(); MWA signing happens in components and is handed in here.
import AsyncStorage from '@react-native-async-storage/async-storage'
import { Connection, NonceAccount, PublicKey, VersionedTransaction } from '@solana/web3.js'
import { getAssociatedTokenAddressSync } from '@solana/spl-token'
import { useSyncExternalStore } from 'react'
import { buildGiftTx, giftMemo, giftValue, inspectGiftTx, makePacket, paysOwner, snapshotHash, verifyPacket } from '@/shared/gift'
import { verifyPassport } from '@/shared/passport'
import { GIFT_TOKENS } from '@/shared/tokens'
import { SimTransport, type Neighbour, type Transport } from './transport'

export const RPC_URL = 'https://api.devnet.solana.com'
export const connection = new Connection(RPC_URL, 'confirmed')

export type Signed = { body: string; sig: string; signer: string; minis?: Record<string, Signed> }
import type { Hop, Packet } from '@/shared/gift'
export type { Hop, Packet }

/**
 * Red Pocket API (Go backend: signed CoinGecko passports + setup sponsorship). Release builds default to the
 * hosted instance. Override at build time with EXPO_PUBLIC_API_URL, at run time in Settings, or with
 * redpocket://config?proxy=http://localhost:8790 for the emulator demo.
 */
export const DEFAULT_API_URL = (process.env.EXPO_PUBLIC_API_URL || 'https://api.channguyen.io.vn/redpocket').replace(/\/$/, '')
export type Receipt = {
  id: string
  signature: string
  slot: number | null
  status: 'confirmed' | 'failed'
  err?: string
  route: { peer: string; name: string; online: boolean }[]
  submittedBy: { peer: string; name: string }
  at: number
  valueAtTap: { usd: number; rate: number; fetchedAt: number }
  valueAtSettlement?: { usd: number; rate: number; fetchedAt: number } | null
  latestQuote?: Signed | null
}
export type Role = 'giver' | 'receiver' | 'relay'
export type PacketRecord = {
  packet: Packet
  role: Role
  status: 'carrying' | 'submitting' | 'confirmed' | 'failed'
  receivedFrom?: string
  forwardedTo: string[]
  receipt?: Receipt
  opened?: boolean
  firstSeen: number
}
export type NonceSlot = { account: string; value: string | null; state: 'ready' | 'used'; giftId?: string }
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
  settings: { proxyUrl: string; simUrl: string; transport: 'sim' | 'nearby' | 'off' }
  online: boolean
  onlineCheckedAt: number
  transportStatus: string
  wallet: string | null
  receiving: boolean
  passport: PassportState | null
  nonces: NonceSlot[]
  balances: Record<string, string> // devnet mint ('native' for SOL) -> raw amount
  balancesAt: number
  peers: Peer[]
  packets: Record<string, PacketRecord>
  log: { at: number; text: string }[]
  ready: boolean
}

const DEFAULTS: State = {
  me: { id: '', name: '' },
  settings: { proxyUrl: DEFAULT_API_URL, simUrl: 'ws://localhost:8791', transport: 'sim' },
  online: false,
  onlineCheckedAt: 0,
  transportStatus: 'off',
  wallet: null,
  receiving: false,
  passport: null,
  nonces: [],
  balances: {},
  balancesAt: 0,
  peers: [],
  packets: {},
  log: [],
  ready: false,
}

const PERSIST: (keyof State)[] = ['me', 'settings', 'passport', 'nonces', 'balances', 'balancesAt', 'packets', 'log', 'receiving']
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
const NAMES = ['Lan', 'Bao', 'Chi', 'Minh', 'Hoa', 'Tuan', 'Mai', 'Khoa']

// ---------------------------------------------------------------- lifecycle
let transport: Transport | null = null
let timers: ReturnType<typeof setInterval>[] = []

export async function boot() {
  if (state.ready) return
  try {
    const raw = await AsyncStorage.getItem(KEY)
    if (raw) state = { ...state, ...JSON.parse(raw) }
  } catch {}
  if (!state.me.id) state = { ...state, me: { id: randomId(), name: NAMES[Math.floor(Math.random() * NAMES.length)] } }
  set({ ready: true, peers: [] })
  restartTransport()
  checkOnline()
  timers.push(setInterval(checkOnline, 5000))
  timers.push(setInterval(() => state.online && refreshOnline().catch(() => {}), 60_000))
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
  transport.onFrame((f) => handleFrame(f).catch((e) => log(`frame error: ${e?.message ?? e}`)))
  transport.start(state.me)
}

export function updateSettings(patch: Partial<State['settings']>) {
  set((s) => ({ settings: { ...s.settings, ...patch } }))
  if (patch.transport || patch.simUrl) restartTransport()
}
export function rename(name: string) {
  set((s) => ({ me: { ...s.me, name: name.trim().slice(0, 16) || s.me.name } }))
  restartTransport()
}
export function setWallet(wallet: string | null) {
  if (wallet === state.wallet) return
  set({ wallet })
  sayHello()
  if (wallet && state.online) refreshOnline().catch(() => {})
}
export function setReceiving(receiving: boolean) {
  set({ receiving })
  sayHello()
}

// ---------------------------------------------------------------- connectivity
async function checkOnline() {
  let ok = false
  try {
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), 3000)
    const res = await fetch(RPC_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getHealth' }),
      signal: ctrl.signal,
    })
    clearTimeout(t)
    ok = res.ok
  } catch {}
  const was = state.online
  set({ online: ok, onlineCheckedAt: Date.now() })
  if (ok !== was) {
    log(ok ? 'Internet is back: Solana devnet reachable' : 'Offline: Solana devnet unreachable')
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

async function refreshNonces() {
  if (!state.nonces.length) return
  const infos = await connection.getMultipleAccountsInfo(state.nonces.map((n) => new PublicKey(n.account)))
  set((s) => ({
    nonces: s.nonces.map((n, i) => {
      const info = infos[i]
      if (!info) return n
      const value = NonceAccount.fromAccountData(info.data).nonce
      // A used slot becomes ready again once its nonce value has moved on (gift landed or was revoked).
      if (n.state === 'used' && value !== n.value) return { account: n.account, value, state: 'ready' }
      return { ...n, value }
    }),
  }))
}

async function refreshBalances() {
  if (!state.wallet) return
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
  set({ balances, balancesAt: Date.now() })
}

// ---------------------------------------------------------------- setup (online)
export async function requestSetup(wallet: string) {
  const res = await fetch(`${state.settings.proxyUrl}/api/setup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ wallet, nonces: 3 }),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? 'setup failed')
  return data as { setupTx: string; nonceAccounts: string[]; nonceSignature: string; mirrorSignature: string; passport: Signed; lastValidBlockHeight: number }
}

export async function finishSetup(signed: { serialize(): Uint8Array }, data: Awaited<ReturnType<typeof requestSetup>>) {
  // MWA may hand back a legacy Transaction or a VersionedTransaction; the blockhash is the one we were given.
  const blockhash = VersionedTransaction.deserialize(new Uint8Array(Buffer.from(data.setupTx, 'base64'))).message.recentBlockhash
  const sig = await connection.sendRawTransaction(signed.serialize())
  await connection.confirmTransaction(
    { signature: sig, blockhash, lastValidBlockHeight: data.lastValidBlockHeight },
    'confirmed',
  )
  const fresh = data.nonceAccounts.map((account) => ({ account, value: null, state: 'ready' as const }))
  set((s) => ({ nonces: [...s.nonces, ...fresh] }))
  const v = verifyPassport(data.passport)
  if (v.ok) set({ passport: { signed: data.passport, fetchedAt: v.passport.fetchedAt, source: 'proxy', receivedAt: Date.now() } })
  await refreshOnline()
  log(`Offline kit ready: ${fresh.length} durable nonces, setup tx ${sig.slice(0, 8)}…`)
  return sig
}

// ---------------------------------------------------------------- giving (works offline)
export function readyNonce() {
  return state.nonces.find((n) => n.state === 'ready' && n.value)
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
  const amountRaw = BigInt(Math.floor(input.amount * 10 ** token.decimals))
  const have = BigInt(state.balances[token.devnetMint] ?? '0')
  if (amountRaw > have) throw new Error(`Not enough ${token.symbol} in this wallet`)
  const memo = giftMemo({ usd: input.usd, rate: entry.priceUsd, snap: snapshotHash(mini), msg: input.greeting })
  const tx = buildGiftTx({
    from: state.wallet,
    to: input.to,
    token,
    amountRaw,
    nonceAccount: nonce.account,
    nonceValue: nonce.value!,
    memo,
  })
  return { tx, nonce, mini, token, amountRaw }
}

/** Called right after MWA signTransactions returns. The nonce slot is burned locally before anything leaves. */
export function handOver(
  signed: VersionedTransaction,
  built: ReturnType<typeof buildGift>,
  target: { peerId?: string; name: string; wallet: string },
) {
  const signedTx = Buffer.from(signed.serialize()).toString('base64')
  const packet = makePacket({
    signedTx,
    priceSnapshot: built.mini,
    from: { name: state.me.name, wallet: state.wallet ?? undefined },
    to: { name: target.name, wallet: target.wallet },
    symbol: built.token.symbol,
  })
  packet.hopPath = [{ peer: state.me.id, name: state.me.name, online: state.online, at: now() }]
  set((s) => ({
    nonces: s.nonces.map((n) => (n.account === built.nonce.account ? { ...n, state: 'used', giftId: packet.id } : n)),
    balances: {
      ...s.balances,
      [built.token.devnetMint]: String(BigInt(s.balances[built.token.devnetMint] ?? '0') - built.amountRaw),
    },
    packets: { ...s.packets, [packet.id]: { packet, role: 'giver', status: 'carrying', forwardedTo: [], firstSeen: Date.now() } },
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
  transport?.broadcast({
    t: 'hello',
    name: state.me.name,
    wallet: state.receiving ? state.wallet : undefined,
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
    if (r.status === 'carrying' && r.packet.ttl > 0 && !r.packet.hopPath.some((h) => h.peer === peerId) && !r.forwardedTo.includes(peerId)) {
      forward(r.packet.id, [peerId])
    }
    if (r.receipt && !receiptDelivered.has(`${r.packet.id}:${peerId}`)) {
      // A receipt that could not travel back earlier: hand it to the predecessor when it reappears.
      const route = r.receipt.route.map((h) => h.peer)
      const i = route.indexOf(state.me.id)
      if (i > 0 && route[i - 1] === peerId) sendReceipt(r.receipt, peerId)
    }
  }
}

function forward(id: string, to?: string[]) {
  const r = state.packets[id]
  if (!r || r.packet.ttl <= 0) return
  const targets = (to ?? state.peers.map((p) => p.id)).filter(
    (p) => !r.packet.hopPath.some((h) => h.peer === p) && p !== r.receivedFrom,
  )
  for (const p of targets) {
    transport?.send(p, { t: 'packet', packet: r.packet })
    markForwarded(id, p)
    const name = state.peers.find((x) => x.id === p)?.name ?? p
    log(`Relayed ${id.slice(0, 6)}… to ${name}`)
  }
}

async function handleFrame(f: { from: string; fromName?: string; body: any }) {
  const b = f.body ?? {}
  if (b.t === 'hello') {
    set((s) => ({
      peers: s.peers.map((p) =>
        p.id === f.from ? { ...p, name: b.name ?? p.name, wallet: b.wallet, receiving: !!b.receiving, online: !!b.online, seen: Date.now() } : p,
      ),
    }))
    return
  }
  if (b.t === 'packet') return void acceptPacket(b.packet as Packet, { id: f.from, name: f.fromName ?? f.from })
  if (b.t === 'receipt') return void acceptReceipt(b.receipt as Receipt, f.from)
}

/** Verify, store, adopt fresher prices, then submit (online) or forward (offline). */
export function acceptPacket(incoming: Packet, from: { id: string; name: string }) {
  const v = verifyPacket(incoming)
  if (!v.ok) {
    log(`Dropped packet from ${from.name}: ${v.errors[0]}`)
    return { ok: false as const, error: v.errors[0] }
  }
  const packet: Packet = { ...incoming }
  if (packet.latestQuote && !v.latest) delete packet.latestQuote // bad latestQuote: strip, keep the money
  // Prices travel with the money: adopt a fresher quote carried by the packet.
  const carried = v.latest ?? v.snapshot
  if (carried && (!state.passport || carried.fetchedAt > state.passport.fetchedAt) && !state.online) {
    // Only the mini (one token) is carried; keep it as a partial passport for display.
    const signed = (v.latest ? packet.latestQuote : packet.priceSnapshot) as Signed
    set({ passport: mergeMini(signed, carried, from.name) })
  }
  const existing = state.packets[packet.id]
  if (existing) {
    if (existing.receipt && from.id !== 'link') sendReceipt(existing.receipt, from.id) // they missed it
    return { ok: true as const, id: packet.id, duplicate: true }
  }
  const isMine = !!state.wallet && paysOwner(v.gift!.transfer, state.wallet)
  packet.hopPath = [...packet.hopPath, { peer: state.me.id, name: state.me.name, online: state.online, at: now() }]
  if (state.online && state.passport) {
    const mini = state.passport.signed.minis?.[packet.meta.symbol ?? '']
    const lv = mini ? verifyPassport(mini) : null
    if (mini && lv?.ok && lv.passport.fetchedAt > (v.latest?.fetchedAt ?? v.snapshot!.fetchedAt)) packet.latestQuote = mini
  }
  if (!isMine) packet.ttl = packet.ttl - 1
  set((s) => ({
    packets: {
      ...s.packets,
      [packet.id]: { packet, role: isMine ? 'receiver' : 'relay', status: 'carrying', receivedFrom: from.id, forwardedTo: [], firstSeen: Date.now() },
    },
  }))
  log(isMine ? `A red envelope for you from ${packet.meta.from?.name ?? 'someone'}!` : `Carrying ${packet.id.slice(0, 6)}… for ${packet.meta.to?.name ?? 'someone'}`)
  if (state.online) submit(packet.id)
  else forward(packet.id)
  return { ok: true as const, id: packet.id, duplicate: false }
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
    if (status !== 'confirmed' && !err) err = 'not confirmed in time'
    const info = inspectGiftTx(r.packet.signedTx)
    const latest = mini ? verifyPassport(mini) : null
    const settleValue = latest?.ok ? giftValue(info, latest.passport) : null
    const receipt: Receipt = {
      id,
      signature,
      slot,
      status,
      err: status === 'confirmed' ? undefined : err,
      route: state.packets[id].packet.hopPath.map((h) => ({ peer: h.peer, name: h.name, online: h.online })),
      submittedBy: { peer: state.me.id, name: state.me.name },
      at: now(),
      valueAtTap: { usd: info.memo!.usd, rate: info.memo!.rate, fetchedAt: JSON.parse(r.packet.priceSnapshot.body).fetchedAt },
      valueAtSettlement: settleValue
        ? { usd: Math.round(settleValue.usd * 100) / 100, rate: settleValue.entry.priceUsd, fetchedAt: settleValue.fetchedAt }
        : null,
      latestQuote: mini ?? null,
    }
    log(status === 'confirmed' ? `Settled ${id.slice(0, 6)}… on devnet (slot ${slot})` : `Submit failed: ${receipt.err}`)
    acceptReceipt(receipt, state.me.id)
  } finally {
    submitting.delete(id)
    if (state.packets[id]?.status === 'submitting') patchRecord(id, { status: 'carrying' })
  }
}

function patchRecord(id: string, patch: Partial<PacketRecord>) {
  set((s) => (s.packets[id] ? { packets: { ...s.packets, [id]: { ...s.packets[id], ...patch } } } : {}))
}

const receiptDelivered = new Set<string>()
function sendReceipt(receipt: Receipt, to: string) {
  transport?.send(to, { t: 'receipt', receipt })
  receiptDelivered.add(`${receipt.id}:${to}`)
}

/** Receipts travel back along the remembered route: each hop hands it to the hop before it. */
function acceptReceipt(receipt: Receipt, from: string) {
  const r = state.packets[receipt.id]
  if (r?.receipt && r.receipt.status === 'confirmed') return
  if (r) {
    patchRecord(receipt.id, { receipt, status: receipt.status === 'confirmed' ? 'confirmed' : 'failed' })
    if (r.role === 'giver') {
      refreshNonces().catch(() => {})
      log(receipt.status === 'confirmed' ? `Receipt: your gift to ${r.packet.meta.to?.name} landed (via ${receipt.submittedBy.name})` : `Receipt: gift failed (${receipt.err})`)
    } else if (from !== state.me.id) {
      log(`Receipt for ${receipt.id.slice(0, 6)}… passing back`)
    }
  }
  const route = receipt.route.map((h) => h.peer)
  const i = route.indexOf(state.me.id)
  if (i > 0) {
    const prev = route[i - 1]
    if (state.peers.some((p) => p.id === prev)) sendReceipt(receipt, prev)
    else log(`Holding receipt until ${receipt.route[i - 1].name} is back in range`)
  }
  if (state.online && r?.role === 'giver') refreshBalances().catch(() => {})
}

export function markOpened(id: string) {
  patchRecord(id, { opened: true })
}

export function tokenAta(owner: string, mint: string) {
  return getAssociatedTokenAddressSync(new PublicKey(mint), new PublicKey(owner), true).toBase58()
}

export function resetLocalData() {
  set({ packets: {}, log: [], nonces: [], balances: {}, passport: null })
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
