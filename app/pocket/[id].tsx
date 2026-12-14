// Join or chip in (11) and the lucky draw (8). A pocket announced by a nearby phone: join (shake or tap) to get the
// next share, signed by the pocket on the host's phone with no internet. Chip-ins are ordinary gifts to the pocket
// ("Goes to Lan's pocket") and the host gets them back when the pocket ends.
import React, { useEffect, useRef, useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { rpAlert } from '@/components/sheet'
import { router, useLocalSearchParams } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { Accelerometer } from 'expo-sensors'
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated'
import type { VersionedTransaction } from '@solana/web3.js'
import { useReduceMotion } from '@/components/art'
import { Icon } from '@/components/icons'
import { BackButton, Btn, C, F, Logo, Page, initial } from '@/components/rp'
import { buildGift, chipInTarget, claimLinkPocket, fetchLinkPocket, getState, handOver, joinPocket, linkClaimStatus, markOpened, payoutSettled, useEngine, type LinkClaim, type LinkPocket, type PacketRecord } from '@/lib/engine'
import { fmtQty } from '@/lib/holdings'
import { useWallet } from '@/lib/signer'
import { friendlyError, isSignCancelled } from '@/lib/wallet'
import { chipInSummary } from '@/shared/approval'
import { giftValue, verifyPacket } from '@/shared/gift'

function useShake(on: boolean, fire: () => void) {
  const cb = useRef(fire)
  cb.current = fire
  useEffect(() => {
    if (!on) return
    Accelerometer.setUpdateInterval(80)
    let hits = 0
    let last = 0
    const sub = Accelerometer.addListener(({ x, y, z }) => {
      if (Math.sqrt(x * x + y * y + z * z) > 1.7) {
        const t = Date.now()
        hits = t - last < 1200 ? hits + 1 : 1
        last = t
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {})
        if (hits >= 2) cb.current()
      }
    })
    return () => sub.remove()
  }, [on])
}

function HostChip({ name, sub }: { name: string; sub: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.surface, paddingLeft: 6, paddingRight: 12, paddingVertical: 6, borderRadius: 999 }}>
      <View style={{ width: 24, height: 24, borderRadius: 999, backgroundColor: C.text, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontFamily: F.xb, fontSize: 11, color: C.bg }}>{initial(name)}</Text>
      </View>
      <Text style={{ fontFamily: F.sb, fontSize: 13, color: C.muted }}>
        {name}&apos;s {sub}
      </Text>
    </View>
  )
}

export default function PocketScreen() {
  const { id, link } = useLocalSearchParams<{ id: string; link?: string }>()
  const np = useEngine((s) => s.nearbyPockets[id])
  const join = useEngine((s) => s.myJoins[id])
  const packets = useEngine((s) => s.packets)
  const payout = Object.values(packets).find((r) => r.pocket === id && r.pocketKind === 'payout' && r.role === 'receiver')
  const chips = Object.values(packets).filter((r) => r.pocket === id && r.pocketKind === 'chip' && r.role === 'giver')
  if (payout) return <PacketDraw r={payout} hostName={np?.host ?? payout.packet.meta?.from?.name ?? 'Someone'} claims={np?.claims} n={np?.n} totalUsd={np?.totalUsd} />
  if (link) return <LinkJoin id={id} />
  if (!np) {
    return (
      <Page>
        <BackButton />
        <Text style={{ fontFamily: F.b, fontSize: 15, color: C.text, marginTop: 24 }}>This pocket is out of range.</Text>
        <Text style={{ fontFamily: F.sb, fontSize: 13, color: C.muted, marginTop: 6 }}>Move closer to the phone sharing it.</Text>
      </Page>
    )
  }
  return <Join id={id} chipsUsd={chips.reduce((a, r) => a + (verifyPacket(r.packet).gift?.memo?.usd ?? 0), 0)} joining={!!join && !join.error} error={join?.error} />
}

function Join({ id, chipsUsd, joining, error }: { id: string; chipsUsd: number; joining: boolean; error?: string }) {
  const np = useEngine((s) => s.nearbyPockets[id])!
  const w = useWallet()
  const [busy, setBusy] = useState<number | null>(null)
  const pop = useSharedValue(1)
  const left = np.n - np.claims.length
  const doJoin = () => {
    if (joining || left <= 0) return
    try {
      joinPocket(id)
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
    } catch (e) {
      rpAlert('Could not join', friendlyError(e))
    }
  }
  useShake(!joining && left > 0, doJoin)
  const chipIn = async (usd: number) => {
    setBusy(usd)
    try {
      const t = chipInTarget(id)
      const passport = getState().passport
      const entry = passport ? JSON.parse(passport.signed.body).tokens.find((x: any) => x.symbol === np.symbol) : null
      if (!entry?.priceUsd) throw new Error('No price for that coin yet')
      const built = buildGift({ to: t.wallet, symbol: np.symbol, amount: usd / entry.priceUsd, usd, greeting: `Chip-in to ${np.host}'s pocket` })
      const summary = chipInSummary({
        usd,
        symbol: np.symbol,
        qty: usd / entry.priceUsd,
        rate: entry.priceUsd,
        snapshotAt: passport ? JSON.parse(passport.signed.body).fetchedAt : null,
        toName: np.host,
        toWallet: t.wallet,
        host: np.host,
      })
      const signed = (await w.signTransactions([built.tx], summary))[0] as VersionedTransaction
      handOver(signed, built, t, { pocket: id, pocketKind: 'chip' })
      pop.value = withSequence(withSpring(1.08, { damping: 6 }), withTiming(1, { duration: 200 }))
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
    } catch (e) {
      if (!isSignCancelled(e)) rpAlert('Could not chip in', friendlyError(e))
    } finally {
      setBusy(null)
    }
  }
  const potStyle = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }))
  return (
    <Page style={{ paddingBottom: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }}>
        <BackButton />
        <HostChip name={np.host} sub="lucky pocket" />
        <View style={{ width: 44 }} />
      </View>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
        <Text style={{ fontFamily: F.sb, fontSize: 14, color: C.muted }}>In the pot</Text>
        <Animated.Text style={[{ fontFamily: F.xb, fontSize: 64, letterSpacing: -2.5, color: C.text, fontVariant: ['tabular-nums'] }, potStyle]}>
          ${(np.totalUsd + chipsUsd).toFixed(2)}
        </Animated.Text>
        <Text style={{ fontFamily: F.sb, fontSize: 13, color: C.muted }}>
          in {np.symbol} · {np.split === 'lucky' ? 'lucky split' : 'equal split'}
        </Text>
        {chipsUsd > 0 ? (
          <View style={{ paddingHorizontal: 11, paddingVertical: 5, borderRadius: 999, backgroundColor: 'rgba(242,193,78,0.14)' }}>
            <Text style={{ fontFamily: F.b, fontSize: 12, color: C.gold }}>+${chipsUsd.toFixed(2)} from you · pending</Text>
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 18 }}>
          {Array.from({ length: np.n }, (_, i) => {
            const c = np.claims[i]
            return c ? (
              <View key={i} style={{ width: 42, height: 42, borderRadius: 999, backgroundColor: C.surface2, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontFamily: F.xb, fontSize: 14, color: C.text }}>{initial(c.name)}</Text>
              </View>
            ) : (
              <View key={i} style={{ width: 42, height: 42, borderRadius: 999, borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.line }} />
            )
          })}
        </View>
        <Text style={{ fontFamily: F.b, fontSize: 13, color: left > 0 ? C.text : C.muted }}>{left > 0 ? `${left} of ${np.n} left` : 'All opened'}</Text>
      </View>

      <View style={{ backgroundColor: C.surface, borderRadius: 20, padding: 16, gap: 12, marginBottom: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ fontFamily: F.b, fontSize: 15, color: C.text }}>Chip in</Text>
          <Text style={{ fontFamily: F.sb, fontSize: 12, color: C.muted }}>Goes to {np.host}&apos;s pocket</Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {[1, 5, 10].map((v) => (
            <Pressable key={v} disabled={busy != null} onPress={() => chipIn(v)} style={{ flex: 1, minHeight: 44, borderRadius: 12, backgroundColor: C.surface2, alignItems: 'center', justifyContent: 'center', opacity: busy != null && busy !== v ? 0.5 : 1 }}>
              <Text style={{ fontFamily: F.b, fontSize: 15, color: C.gold }}>{busy === v ? '…' : `+$${v}`}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      {error ? <Text style={{ fontFamily: F.sb, fontSize: 12, color: C.link, textAlign: 'center', marginBottom: 8 }}>{error}</Text> : null}
      <Pressable
        disabled={joining || left <= 0}
        onPress={doJoin}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: pressed ? C.redPressed : C.red, borderRadius: 18, padding: 6, paddingRight: 18, minHeight: 60, opacity: left <= 0 ? 0.5 : 1 })}
      >
        <View style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: C.redPressed, alignItems: 'center', justifyContent: 'center' }}>
          <Logo size={22} inverted />
        </View>
        <Text style={{ fontFamily: F.b, fontSize: 17, color: C.white }}>{joining ? 'Opening your share…' : left > 0 ? 'Join · shake to open' : 'No shares left'}</Text>
      </Pressable>
    </Page>
  )
}

/** Lucky draw (8): the number rolls, then lands on the share this phone got. */
function PacketDraw({ r, ...rest }: { r: PacketRecord; hostName: string; claims?: { name: string; usd: number }[]; n?: number; totalUsd?: number }) {
  const v = verifyPacket(r.packet)
  const value = v.snapshot ? giftValue(v.gift, v.snapshot) : null
  const meme = value ? !['SOL', 'USDC'].includes(value.symbol) : false
  return (
    <LuckyDraw
      {...rest}
      usd={v.gift?.memo?.usd ?? value?.usd ?? 0}
      amountText={meme && value ? fmtQty(value.amount, value.symbol) : undefined}
      settled={r.receipt?.status === 'confirmed'}
      opened={!!r.opened}
      onLanded={() => markOpened(r.packet.id)}
    />
  )
}

function LuckyDraw(p: { usd: number; amountText?: string; settled: boolean; opened: boolean; onLanded: () => void; hostName: string; claims?: { name: string; usd: number }[]; n?: number; totalUsd?: number }) {
  const { usd, hostName, claims, n, totalUsd } = p
  const reduce = useReduceMotion()
  const [shown, setShown] = useState(reduce || p.opened ? usd : 0)
  const [landed, setLanded] = useState(reduce || p.opened)
  const crown = useSharedValue(reduce || p.opened ? 1 : 0)
  const all = claims ?? []
  const best = all.length ? Math.max(...all.map((c) => c.usd)) : usd
  const luckiest = usd >= best - 0.005
  useEffect(() => {
    if (landed) return
    const t0 = Date.now()
    const max = Math.max(usd * 2.2, 1)
    const id = setInterval(() => {
      const prog = (Date.now() - t0) / 1300
      if (prog >= 1) {
        clearInterval(id)
        setShown(usd)
        setLanded(true)
        p.onLanded()
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
        crown.value = withSpring(1, { damping: 7 })
        return
      }
      setShown(Math.random() * max)
    }, 60)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const crownStyle = useAnimatedStyle(() => ({ transform: [{ scale: crown.value }], opacity: crown.value }))
  const settled = p.settled
  const opened = all.length
  const openedUsd = all.reduce((a, c) => a + c.usd, 0)
  const ranked = [...all].sort((a, b) => b.usd - a.usd)
  return (
    <Page style={{ paddingBottom: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }}>
        <BackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/pockets'))} />
        <HostChip name={hostName} sub="lucky pocket" />
        <View style={{ width: 44 }} />
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: 12 }}>
        <View style={{ alignItems: 'center', gap: 8, paddingTop: 34, paddingBottom: 24 }}>
          <Text style={{ fontFamily: F.sb, fontSize: 15, color: C.muted }}>You got</Text>
          <Text style={{ fontFamily: F.xb, fontSize: 68, letterSpacing: -3, color: C.gold, fontVariant: ['tabular-nums'] }}>${shown.toFixed(2)}</Text>
          {p.amountText && landed ? <Text style={{ fontFamily: F.b, fontSize: 15, color: C.muted }}>{p.amountText}</Text> : null}
          {landed && luckiest && all.length > 1 ? (
            <Animated.View style={[{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: 'rgba(242,193,78,0.14)', marginTop: 4 }, crownStyle]}>
              <Icon name="crown" size={15} weight="fill" color={C.gold} />
              <Text style={{ fontFamily: F.b, fontSize: 13, color: C.gold }}>Luckiest so far</Text>
            </Animated.View>
          ) : null}
          <Text style={{ fontFamily: F.sb, fontSize: 12, color: settled ? C.successSoft : C.gold, marginTop: 6 }}>{settled ? '✓ On Solana' : 'Not on Solana yet · waiting for relay'}</Text>
        </View>
        {n ? (
          <View style={{ backgroundColor: C.surface, borderRadius: 22, paddingTop: 16, paddingHorizontal: 16, paddingBottom: 6, gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={{ fontFamily: F.b, fontSize: 14, color: C.text }}>
                {opened} of {n} opened
              </Text>
              <Text style={{ fontFamily: F.sb, fontSize: 12, color: C.muted, fontVariant: ['tabular-nums'] }}>
                ${openedUsd.toFixed(2)} / ${totalUsd}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 5 }}>
              {Array.from({ length: n }, (_, i) => (
                <View key={i} style={{ flex: 1, height: 5, borderRadius: 5, backgroundColor: i < opened ? (ranked[0] && all[i]?.usd === ranked[0].usd ? C.gold : C.red) : C.line }} />
              ))}
            </View>
            <View>
              {ranked.map((c, i) => (
                <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, borderTopWidth: 1, borderTopColor: C.surface2 }}>
                  <View style={{ width: 32, height: 32, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: i === 0 ? C.gold : C.surface2 }}>
                    <Text style={{ fontFamily: F.xb, fontSize: 12, color: i === 0 ? C.bg : C.text }}>{initial(c.name)}</Text>
                  </View>
                  <Text style={{ flex: 1, fontFamily: F.b, fontSize: 14, color: C.text }}>{c.name}</Text>
                  {i === 0 ? <Icon name="crown" size={14} weight="fill" color={C.gold} /> : null}
                  <Text style={{ fontFamily: F.b, fontSize: 14, color: i === 0 ? C.gold : C.text, fontVariant: ['tabular-nums'] }}>${c.usd.toFixed(2)}</Text>
                </View>
              ))}
              {Array.from({ length: Math.max(0, n - opened) }, (_, i) => (
                <View key={`w${i}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, borderTopWidth: 1, borderTopColor: C.surface2 }}>
                  <View style={{ width: 32, height: 32, borderRadius: 999, borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.line }} />
                  <Text style={{ fontFamily: F.b, fontSize: 14, color: '#6E625F' }}>Waiting…</Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}
      </ScrollView>
      <Btn title="Done" onPress={() => router.replace('/')} />
    </Page>
  )
}

/** Invite link (needs internet): the API hands out a slot; the host's phone signs the share while it is online. */
function LinkJoin({ id }: { id: string }) {
  const online = useEngine((s) => s.online)
  const [lp, setLp] = useState<LinkPocket | null>(null)
  const [claim, setClaim] = useState<LinkClaim | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    let live = true
    const tick = async () => {
      try {
        const pub = await fetchLinkPocket(id)
        if (!live) return
        setLp(pub)
        setErr(null)
        const c = await linkClaimStatus(id)
        if (live && c) setClaim(c)
        if (c?.status === 'paid' && c.sig && !settled) payoutSettled(pub.cluster, c.sig).then((ok) => live && ok && setSettled(true))
      } catch (e) {
        if (live) setErr(friendlyError(e))
      }
    }
    tick()
    const t = setInterval(tick, 3000)
    return () => {
      live = false
      clearInterval(t)
    }
  }, [id, settled])
  const doJoin = async () => {
    setBusy(true)
    setErr(null)
    try {
      setClaim(await claimLinkPocket(id))
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
    } catch (e) {
      setErr(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }
  const left = lp?.slotsLeft ?? 0
  const queued = claim?.status === 'queued'
  useShake(!!lp && !claim && online && !busy && left > 0 && lp.open, doJoin)
  if (claim?.status === 'paid') {
    return (
      <LuckyDraw
        usd={claim.usd ?? 0}
        settled={settled}
        opened={false}
        onLanded={() => {}}
        hostName={lp?.host ?? 'Someone'}
      />
    )
  }
  const usedSlots = lp ? lp.n - left : 0
  return (
    <Page style={{ paddingBottom: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }}>
        <BackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/pockets'))} />
        {lp ? <HostChip name={lp.host} sub="lucky pocket" /> : null}
        <View style={{ width: 44 }} />
      </View>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
        <Text style={{ fontFamily: F.sb, fontSize: 14, color: C.muted }}>In the pot</Text>
        <Text style={{ fontFamily: F.xb, fontSize: 64, letterSpacing: -2.5, color: C.text, fontVariant: ['tabular-nums'] }}>{lp ? `$${lp.totalUsd.toFixed(2)}` : '…'}</Text>
        {lp ? (
          <Text style={{ fontFamily: F.sb, fontSize: 13, color: C.muted }}>
            in {lp.symbol} · {lp.split === 'lucky' ? 'lucky split' : 'equal split'} · invite link
          </Text>
        ) : null}
        {lp ? (
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 18 }}>
            {Array.from({ length: lp.n }, (_, i) =>
              i < usedSlots ? (
                <View key={i} style={{ width: 42, height: 42, borderRadius: 999, backgroundColor: C.surface2, alignItems: 'center', justifyContent: 'center' }}>
                  <View style={{ width: 10, height: 10, borderRadius: 999, backgroundColor: C.muted }} />
                </View>
              ) : (
                <View key={i} style={{ width: 42, height: 42, borderRadius: 999, borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.line }} />
              ),
            )}
          </View>
        ) : null}
        {lp ? (
          <Text style={{ fontFamily: F.b, fontSize: 13, color: left > 0 && lp.open ? C.text : C.muted }}>
            {!lp.open ? 'This pocket has ended' : left > 0 ? `${left} of ${lp.n} left` : 'All opened'}
          </Text>
        ) : null}
        {queued ? (
          <Text style={{ fontFamily: F.sb, fontSize: 13, color: C.gold, textAlign: 'center', marginTop: 8, paddingHorizontal: 24 }}>
            {lp?.hostOnline ? `Your share is being signed on ${lp.host}'s phone…` : `Your slot is saved. ${lp?.host ?? 'The host'}'s phone pays it when it is online.`}
          </Text>
        ) : null}
        {claim?.status === 'refused' ? <Text style={{ fontFamily: F.sb, fontSize: 13, color: C.link, textAlign: 'center' }}>{claim.reason ?? 'The host could not pay this share'}</Text> : null}
      </View>
      {err ? <Text style={{ fontFamily: F.sb, fontSize: 12, color: C.link, textAlign: 'center', marginBottom: 8 }}>{err}</Text> : null}
      {!online ? <Text style={{ fontFamily: F.sb, fontSize: 12, color: C.gold, textAlign: 'center', marginBottom: 8 }}>Invite links need internet. Nearby pockets work offline.</Text> : null}
      <Pressable
        disabled={!lp || !!claim || busy || !online || left <= 0 || !lp.open}
        onPress={doJoin}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: pressed ? C.redPressed : C.red, borderRadius: 18, padding: 6, paddingRight: 18, minHeight: 60, opacity: !lp || left <= 0 || !online || !lp.open ? 0.5 : 1 })}
      >
        <View style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: C.redPressed, alignItems: 'center', justifyContent: 'center' }}>
          <Logo size={22} inverted />
        </View>
        <Text style={{ fontFamily: F.b, fontSize: 17, color: C.white }}>{queued ? 'Opening your share…' : busy ? 'Joining…' : left > 0 ? 'Join · shake to open' : 'No shares left'}</Text>
      </Pressable>
    </Page>
  )
}
