// The gift composer: a USD amount, SOL or USDC (test USDC on devnet) from the wallet, CoinGecko giftability + exit cap.
import { Icon, type IconName } from '@/components/icons'
import React, { useEffect, useMemo, useState } from 'react'
import { Pressable, TextInput, View } from 'react-native'
import { VersionedTransaction } from '@solana/web3.js'
import { useWallet } from '@/lib/signer'
import * as Haptics from 'expo-haptics'
import { checkEnvelope, formatAge } from '@/shared/policy'
import { clusterMint, tokenLabel } from '@/shared/tokens'
import { friendlyError } from '@/lib/wallet'
import { checkFundTx } from '@/shared/fundcheck'
import { closeSummary, fundSummary, giveSummary, kitSummary } from '@/shared/approval'
import { solUsdNow } from '@/lib/approval'
import { setDraft, useDraftState } from '@/lib/draft'
import {
  addressOf,
  buildGift,
  finishClose,
  finishDevnetFunds,
  finishKit,
  getState,
  handOver,
  kitCost,
  prepareClose,
  prepareKit,
  readyNonce,
  requestDevnetFunds,
  useEngine,
  type Packet,
} from '@/lib/engine'
import { Attribution, Btn, C, Card, Check, Chip, H, T, ago, fmtAmount, fmtUsd, useTick } from './rp'

export const USD_PRESETS = [5, 10, 20, 50]

export type Draft = ReturnType<typeof useGiftDraft>

export function useGiftDraft() {
  useTick(10_000)
  const passportState = useEngine((s) => s.passport)
  const balances = useEngine((s) => s.balances)
  const cluster = useEngine((s) => s.settings.cluster)
  const d = useDraftState()
  const usd = Number(d.digits || '0')
  const symbol = d.symbol
  const greeting = d.greeting
  const setUsd = (v: number) => setDraft({ digits: String(v) })
  const setSymbol = (v: string) => setDraft({ symbol: v })
  const setGreeting = (v: string) => setDraft({ greeting: v })
  const passport = useMemo(() => (passportState ? JSON.parse(passportState.signed.body) : null), [passportState])
  const nowSec = Math.floor(Date.now() / 1000)

  const options = useMemo(() => {
    if (!passport) return []
    return passport.tokens.map((entry: any) => {
      const mint = clusterMint(entry, cluster)
      const reserve = mint === 'native' ? 0.01 : 0 // keep some SOL for fees and rent
      const bal = Math.max(0, Number(BigInt(balances[mint] ?? '0')) / 10 ** entry.decimals - reserve)
      const amount = entry.priceUsd > 0 ? usd / entry.priceUsd : 0
      const check = checkEnvelope(amount, entry, passport, nowSec)
      return { entry, bal, amount, check, capUsd: check.capUsd, enough: bal >= amount }
    })
  }, [passport, balances, usd, nowSec, cluster])

  const chosen = options.find((o: any) => o.entry.symbol === symbol) ?? null
  const ok = usd > 0 && !!chosen && chosen.check.ok && chosen.enough
  return { passport, passportState, usd, setUsd, symbol, setSymbol, greeting, setGreeting, options, chosen, ok, cluster }
}

export function GiftComposer({ draft }: { draft: Draft }) {
  const { passport, passportState, usd, setUsd, symbol, setSymbol, greeting, setGreeting, options, chosen, cluster } = draft
  if (!passport) {
    return (
      <Card>
        <H>No price passport yet</H>
        <T muted>Go online once so the app can fetch a signed CoinGecko snapshot. It is what prices gifts offline.</T>
      </Card>
    )
  }
  return (
    <>
      <Card>
        <H>Worth at least</H>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {USD_PRESETS.map((v) => (
            <Chip key={v} label={`$${v}`} active={usd === v} onPress={() => setUsd(v)} />
          ))}
        </View>
        <T style={{ fontSize: 24, fontWeight: '800', color: C.red }}>{fmtUsd(usd)}</T>
        <TextInput
          value={greeting}
          onChangeText={setGreeting}
          maxLength={60}
          placeholder="Greeting"
          style={{ borderWidth: 1, borderColor: C.line, borderRadius: 12, padding: 12, fontSize: 15, color: C.ink, backgroundColor: C.paper }}
        />
      </Card>

      <Card>
        <H>Gift it as</H>
        <T small muted>
          CoinGecko sets the amount (USD price) and the exit check (deepest mainnet pool): one envelope stays under 5% modeled sell impact and
          2% of sell-side depth.
        </T>
        {options.map((o: any) => {
          const active = o.entry.symbol === symbol
          const blocked = !o.check.giftable
          return (
            <Pressable
              key={o.entry.symbol}
              onPress={() => setSymbol(o.entry.symbol)}
              style={{
                borderWidth: 2,
                borderColor: active ? '#E5363B' : C.line,
                borderRadius: 14,
                padding: 12,
                backgroundColor: '#1B1416',
                gap: 4,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Icon name={active ? 'radio-button-checked' : 'radio-button-unchecked'} size={20} color={active ? '#E5363B' : '#9C8E8A'} />
                <T bold style={{ flex: 1, color: '#F7F2F0' }}>
                  {o.entry.symbol} <T small style={{ color: '#9C8E8A' }}>{tokenLabel(o.entry, cluster)}</T>
                </T>
                <T small bold style={{ color: blocked ? C.red : o.enough ? C.green : C.amber }}>
                  {blocked ? 'Blocked' : !o.enough ? 'Not enough' : 'Giftable'}
                </T>
              </View>
              <T small style={{ color: '#9C8E8A' }}>
                1 {o.entry.symbol} = {fmtUsd(o.entry.priceUsd)} · balance {fmtAmount(o.bal)} {o.entry.symbol}
              </T>
              <T small style={{ color: '#9C8E8A' }}>
                {blocked
                  ? o.check.checks.filter((c: any) => !c.pass).map((c: any) => c.detail).join(' · ')
                  : `Max per envelope ${fmtUsd(o.capUsd)} · ${o.entry.poolName} on ${o.entry.dex}`}
              </T>
            </Pressable>
          )
        })}
      </Card>

      {chosen ? (
        <Card tone="gold">
          <H>
            {fmtAmount(chosen.amount, 6)} {symbol} = {fmtUsd(usd)}
          </H>
          {chosen.check.checks.map((c: any) => (
            <Check key={c.id} pass={c.pass} label={c.label} detail={c.detail} />
          ))}
          <Check
            pass={chosen.check.withinCap}
            label="Within the exit cap"
            detail={`${(chosen.check.modeledImpact * 100).toFixed(6)}% modeled sell impact for this envelope`}
          />
          <Check pass={chosen.enough} label="Covered by your balance" detail={`${fmtAmount(chosen.bal)} ${symbol} available`} />
          <T small muted>
            Snapshot {formatAge(Math.floor(Date.now() / 1000) - passport.fetchedAt)} old. The USD value, the {symbol}/USD rate and a hash of this
            snapshot go into the signed transaction&apos;s memo, so no relay can change the quoted price.
          </T>
        </Card>
      ) : null}
      <Attribution fetchedAt={passport.fetchedAt} via={passportState?.source === 'mesh' ? passportState.via : null} />
    </>
  )
}

/** Sign the gift with MWA (sign only, no send) and hand it over. Works with no internet. */
export function useSignAndHand() {
  const { signTransactions } = useWallet()
  return async (draft: Draft, target: { peerId?: string; name: string; wallet: string }): Promise<Packet> => {
    const built = buildGift({ to: target.wallet, symbol: draft.symbol, amount: draft.chosen!.amount, usd: draft.usd, greeting: draft.greeting })
    const snap = JSON.parse(built.mini.body)
    const summary = giveSummary({
      usd: draft.usd,
      symbol: draft.symbol,
      qty: draft.chosen!.amount,
      rate: snap.tokens[0].priceUsd,
      snapshotAt: snap.fetchedAt,
      toName: target.name,
      toWallet: target.wallet,
    })
    const signed = (await signTransactions([built.tx], summary))[0] as VersionedTransaction
    const packet = handOver(signed, built, target)
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    return packet
  }
}

const sol = (lamports: number) => `${(lamports / 1e9).toFixed(lamports < 1e7 ? 6 : 4)} SOL`

/**
 * Offline kit card: durable nonces, fee balance, price passport. Setup needs internet once. Non-custodial: the
 * giver's wallet pays the nonce rent (shown before signing, refundable) and the fee; Red Pocket never holds funds.
 */
export type KitAction = 'kit' | 'close' | 'fund'

/** Offline-kit actions shared by the kit card and onboarding: devnet faucet, prepare kit, close kit. */
export function useKit() {
  useTick()
  const { account, connect, signTransactions } = useWallet()
  const allNonces = useEngine((s) => s.nonces)
  const cluster = useEngine((s) => s.settings.cluster)
  const online = useEngine((s) => s.online)
  const lamports = useEngine((s) => Number(BigInt(s.balances.native ?? '0')))
  const balancesAt = useEngine((s) => s.balancesAt)
  const passport = useEngine((s) => s.passport)
  const [busy, setBusy] = useState<null | KitAction>(null)
  const [err, setErr] = useState<string | null>(null)
  const [cost, setCost] = useState<Awaited<ReturnType<typeof kitCost>> | null>(null)
  const nonces = useMemo(() => allNonces.filter((n) => (n.cluster ?? 'devnet') === cluster), [allNonces, cluster])
  const ready = nonces.filter((n) => n.state === 'ready' && n.value).length
  const closable = nonces.filter((n) => n.state === 'ready').length
  useEffect(() => {
    if (online) kitCost(3).then(setCost).catch(() => {})
  }, [online, cluster])

  const run = async (kind: KitAction, count = 3): Promise<boolean> => {
    setErr(null)
    setBusy(kind)
    try {
      const acct = account ?? (await connect())
      const wallet = addressOf(acct)!
      if (kind === 'kit') {
        const plan = await prepareKit(wallet, Math.max(1, Math.min(5, count))) // 5 nonce accounts per transaction at most
        const [signed] = await signTransactions([plan.tx], kitSummary({ count: plan.seeds.length, rentLamports: plan.cost.rentLamports, solUsd: solUsdNow() }))
        await finishKit(signed, plan)
      } else if (kind === 'close') {
        const plan = await prepareClose(wallet)
        if (!plan) throw new Error('No unused nonce accounts owned by this wallet')
        const [signed] = await signTransactions([plan.tx], closeSummary({ count: plan.accounts.length, refundLamports: plan.refundLamports, solUsd: solUsdNow() }))
        await finishClose(signed, plan)
      } else {
        const data = await requestDevnetFunds(wallet)
        const tx = VersionedTransaction.deserialize(new Uint8Array(Buffer.from(data.tx, 'base64')))
        const check = checkFundTx(tx, { wallet, cluster: getState().settings.cluster })
        if (!check.ok) throw new Error(check.error)
        const [signed] = await signTransactions([tx], fundSummary({ solGrant: data.solGrant }))
        await finishDevnetFunds(signed, data)
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      return true
    } catch (e: any) {
      setErr(friendlyError(e))
      return false
    } finally {
      setBusy(null)
    }
  }
  return { account, cluster, online, lamports, balancesAt, passport, busy, err, cost, nonces, ready, closable, run }
}

/**
 * Offline kit card: durable nonces, fee balance, price passport. Setup needs internet once. Non-custodial: the
 * giver's wallet pays the nonce rent (shown before signing, refundable) and the fee; Red Pocket never holds funds.
 */
export function OfflineKit() {
  const { cluster, online, lamports, passport, busy, err, cost, nonces, ready, closable, run } = useKit()
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Icon name="backpack" size={22} color={C.red} />
        <H style={{ flex: 1 }}>Offline kit</H>
        <T small bold style={{ color: ready ? C.green : C.amber }}>
          {ready ? `${ready} envelope${ready > 1 ? 's' : ''} ready` : 'Not ready'}
        </T>
      </View>
      <T small muted>
        Durable nonces: {ready} ready / {nonces.length} · Wallet {sol(lamports)} · Price passport{' '}
        {passport ? `${ago(passport.fetchedAt)}${passport.source === 'mesh' ? ` (via ${passport.via})` : ''}` : 'missing'}
      </T>
      {readyNonce() ? null : (
        <T small>Each offline envelope uses one durable nonce account, so a gift can be signed now and land on Solana later.</T>
      )}
      {cost ? (
        <T small>
          3 envelopes: your wallet pays {sol(cost.rentLamports)} rent ({sol(cost.rentEach)} each, refundable when you close them) + {sol(cost.feeLamports)} fee.
          Red Pocket never holds your funds.
        </T>
      ) : null}
      <Btn
        title={nonces.length ? 'Top up offline kit' : 'Prepare offline kit'}
        icon="bolt"
        kind={ready ? 'ghost' : 'primary'}
        busy={busy === 'kit'}
        disabled={!online || !!busy}
        onPress={() => run('kit')}
      />
      {closable ? (
        <Btn title={`Close ${closable} nonce account${closable > 1 ? 's' : ''} · reclaim rent`} icon="savings" kind="ghost" busy={busy === 'close'} disabled={!online || !!busy} onPress={() => run('close')} />
      ) : null}
      {cluster === 'devnet' ? (
        <Btn title="Get devnet test SOL + test USDC" icon="science" kind="ghost" busy={busy === 'fund'} disabled={!online || !!busy} onPress={() => run('fund')} />
      ) : null}
      {!online ? <T small muted>Needs internet once. Gifting itself works offline.</T> : null}
      {err ? <T small style={{ color: C.red }}>{err}</T> : null}
    </Card>
  )
}

export function lastSentTo() {
  const s = getState()
  return Object.values(s.packets).filter((r) => r.role === 'giver')
}
