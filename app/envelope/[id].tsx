// One envelope, three moments: closed (shake to open), on its way (hop dots), settled (big check).
import { Icon, type IconName } from '@/components/icons'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Linking, Pressable, Text, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { Accelerometer } from 'expo-sensors'
import * as Haptics from 'expo-haptics'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated'
import { CountUp, FadeUp, HopDots, SuccessBurst, WigglingEnvelope } from '@/components/art'
import { Attribution, Big, Btn, C, F, Logo, Page, RoundIcon, T, initial } from '@/components/rp'
import { fmtQty } from '@/lib/holdings'
import { markOpened, useEngine, type PacketRecord } from '@/lib/engine'
import { setDraft } from '@/lib/draft'
import { giftValue, verifyPacket } from '@/shared/gift'
import { explorerTx } from '@/shared/tokens'

export default function EnvelopeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const r = useEngine((s) => s.packets[id])
  const v = useMemo(() => (r ? verifyPacket(r.packet) : null), [r])
  if (!r || !v) {
    return (
      <Page>
        <T>Envelope not found.</T>
        <Btn title="Back" onPress={() => router.replace('/')} />
      </Page>
    )
  }
  // Shown value = amount x the signed snapshot's rate (never the sender's memo label).
  const value = v.snapshot ? giftValue(v.gift, v.snapshot) : null
  const usd = value ? Math.round(value.usd * 100) / 100 : 0
  const units = value ? fmtQty(value.amount, value.entry.symbol) : (r.packet.meta.symbol ?? '')
  const meme = !!value && !['SOL', 'USDC'].includes(value.entry.symbol)
  // Done always lands on Home: back() would drop a giver on the stale Give screen under this one.
  const close = () => router.replace('/')
  const details = <RoundIcon icon="info-outline" label="Details" onPress={() => router.push(`/details/${r.packet.id}`)} />

  if (r.role === 'receiver' && !r.opened) return <Closed r={r} verified={v.ok} details={details} symbol={value?.entry.symbol} />
  return <Opened r={r} usd={usd} units={units} meme={meme} details={details} close={close} fetchedAt={v.snapshot?.fetchedAt} />
}

/** Opened/sent → (Done, once settled) → success screen. Envelopes already settled when opened go straight there. */
function Opened(p: { r: PacketRecord; usd: number; units: string; meme?: boolean; details: React.ReactNode; close: () => void; fetchedAt?: number }) {
  const [showSettled, setShowSettled] = useState(p.r.receipt?.status === 'confirmed')
  if (showSettled) return <Settled r={p.r} usd={p.usd} units={p.units} meme={p.meme} details={p.details} close={p.close} />
  return <OnItsWay {...p} onDone={() => (p.r.receipt?.status === 'confirmed' ? setShowSettled(true) : p.close())} />
}

function Header({ left, right }: { left?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }}>
      {left ?? <View style={{ width: 44 }} />}
      {right ?? <View style={{ width: 44 }} />}
    </View>
  )
}

function FromChip({ name }: { name: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.surface, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999 }}>
      <View style={{ width: 22, height: 22, borderRadius: 999, backgroundColor: C.text, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontFamily: F.xb, fontSize: 11, color: C.bg }}>{initial(name)}</Text>
      </View>
      <Text style={{ fontFamily: F.sb, fontSize: 13, color: C.muted }}>From {name}</Text>
    </View>
  )
}

/** Receive: the closed envelope wiggles until the phone is shaken (or tapped). */
function Closed({ r, verified, details, symbol }: { r: PacketRecord; verified: boolean; details: React.ReactNode; symbol?: string }) {
  const out = useSharedValue(1)
  const opening = useRef(false)
  const open = () => {
    if (opening.current) return
    opening.current = true
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
    out.value = withSequence(withSpring(1.12, { damping: 8 }), withTiming(0, { duration: 320, easing: Easing.in(Easing.quad) }))
    setTimeout(() => markOpened(r.packet.id), 380)
  }
  useEffect(() => {
    Accelerometer.setUpdateInterval(80)
    let hits = 0
    let last = 0
    const sub = Accelerometer.addListener(({ x, y, z }) => {
      const g = Math.sqrt(x * x + y * y + z * z)
      if (g > 1.7) {
        const t = Date.now()
        hits = t - last < 1200 ? hits + 1 : 1
        last = t
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {})
        if (hits >= 2) open()
      }
    })
    return () => sub.remove()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const style = useAnimatedStyle(() => ({ transform: [{ scale: out.value }], opacity: out.value > 0.05 ? 1 : 0 }))
  return (
    <Page>
      <Header left={<View style={{ width: 44 }} />} right={details} />
      <View style={{ alignItems: 'center', marginTop: -36 }}>
        <FromChip name={r.packet.meta.from?.name ?? 'someone'} />
      </View>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 34 }}>
        <Pressable onPress={open}>
          <Animated.View style={style}>
            <WigglingEnvelope symbol={symbol === 'USDC' ? '$' : '$'} />
          </Animated.View>
        </Pressable>
        <View style={{ alignItems: 'center', gap: 8 }}>
          <Text style={{ fontFamily: F.xb, fontSize: 28, letterSpacing: -0.6, color: C.text }}>Shake to open</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Icon name={verified ? 'check' : 'close'} size={15} color={verified ? C.successSoft : C.link} />
            <Text style={{ fontFamily: F.sb, fontSize: 13, color: verified ? C.successSoft : C.link }}>{verified ? 'Price checked · money on the way' : 'Could not verify'}</Text>
          </View>
        </View>
      </View>
      <Btn title="Tap to open instead" kind="secondary" onPress={open} />
    </Page>
  )
}

/** Opened or sent, not settled yet: the amount and the hop dots toward Solana. */
function OnItsWay({ r, usd, units, meme, details, onDone, fetchedAt }: { r: PacketRecord; usd: number; units: string; meme?: boolean; details: React.ReactNode; onDone: () => void; fetchedAt?: number }) {
  const from = r.packet.meta.from?.name ?? 'Someone'
  const to = r.toName ?? 'them'
  const title = r.role === 'receiver' ? `${from} gave you` : r.role === 'giver' ? `You gave ${to}` : 'Carrying for someone nearby'
  const failed = r.receipt?.status === 'failed'
  const settled = r.receipt?.status === 'confirmed'
  // Real relay state: phones reached so far (the giver's own hop included); the receipt's route once it is back.
  const reached = (r.receipt?.route ?? r.packet.hopPath).length
  const warnings = [...(r.doubleSigned ? ['Double-signed: only one of these can settle'] : []), ...verifyPacket(r.packet).flags]
  const status = settled ? 'Done' : failed ? 'Failed' : r.status === 'submitting' ? 'Settling now' : r.hint ? 'Reported · checking' : 'Waiting for internet'
  return (
    <Page>
      <Header right={details} />
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
        <FadeUp>
          <Text style={{ fontFamily: F.sb, fontSize: 14, color: C.muted }}>{title}</Text>
        </FadeUp>
        {/* Meme coins: the coin amount is the headline, USD small underneath. */}
        <FadeUp delay={80}>
          <Big size={meme ? 56 : 72}>{meme ? units : `$${usd.toFixed(2)}`}</Big>
        </FadeUp>
        <FadeUp delay={160}>
          <Text style={{ fontFamily: F.sb, fontSize: 14, color: C.muted }}>{meme ? `$${usd.toFixed(2)}` : units}</Text>
        </FadeUp>
      </View>
      <View style={{ backgroundColor: C.surface, borderRadius: 22, padding: 18, gap: 16, marginBottom: 14 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {settled ? <Icon name="check-circle" size={16} color={C.success} /> : null}
            <Text style={{ fontFamily: F.b, fontSize: 14, color: C.text }}>{settled ? 'Settled on Solana' : 'Not on Solana yet'}</Text>
          </View>
          <Text style={{ fontFamily: F.sb, fontSize: 12, color: settled ? C.successSoft : failed ? C.link : C.gold }}>{status}</Text>
        </View>
        <HopDots reached={reached} settled={settled} failed={failed} />
        {failed ? <T small style={{ color: C.link }}>{r.receipt?.err}</T> : null}
        {!settled && warnings.length ? <T small style={{ color: C.gold }}>{warnings.join(' · ')}</T> : null}
      </View>
      <Attribution fetchedAt={fetchedAt} />
      <Btn title="Done" onPress={onDone} style={{ marginTop: 10 }} />
    </Page>
  )
}

/** Settled on Solana: the big check, the path, the Explorer link. */
function Settled({ r, usd, units, meme, details, close }: { r: PacketRecord; usd: number; units: string; meme?: boolean; details: React.ReactNode; close: () => void }) {
  const rc = r.receipt!
  const word = r.role === 'receiver' ? 'Received' : r.role === 'giver' ? 'Sent' : 'Delivered'
  // Privacy: never name the phones that carried it.
  const relays = Math.max(0, rc.route.length - 1)
  const path = relays === 0 ? 'Settled directly' : `Relayed by ${relays} nearby phone${relays > 1 ? 's' : ''}`
  const cluster = r.packet.cluster ?? 'devnet'
  return (
    <Page>
      <Header right={details} />
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 }}>
        <SuccessBurst />
        <FadeUp delay={300}>
          <Text style={{ fontFamily: F.b, fontSize: 18, color: C.text, marginTop: 6 }}>{word}</Text>
        </FadeUp>
        <FadeUp delay={400}>
          {/* Meme coins: the coin amount is the headline, USD small underneath. */}
          {meme ? (
            <Text style={{ fontFamily: F.xb, fontSize: 40, letterSpacing: -1.5, color: C.text, textAlign: 'center' }}>{units}</Text>
          ) : (
            <CountUp to={usd} style={{ fontFamily: F.xb, fontSize: 44, letterSpacing: -1.5, color: C.text }} />
          )}
        </FadeUp>
        {meme ? (
          <FadeUp delay={450}>
            <Text style={{ fontFamily: F.sb, fontSize: 14, color: C.muted, marginTop: -8 }}>${usd.toFixed(2)}</Text>
          </FadeUp>
        ) : null}
        <FadeUp delay={500}>
          <Text style={{ fontFamily: F.sb, fontSize: 13, color: C.muted, textAlign: 'center' }}>{path}</Text>
        </FadeUp>
        <FadeUp delay={600}>
          <Pressable
            onPress={() => Linking.openURL(explorerTx(rc.signature, cluster))}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 16, borderRadius: 999, backgroundColor: pressed ? C.surface2 : C.surface, marginTop: 6 })}
          >
            <Text style={{ fontFamily: F.b, fontSize: 14, color: C.link }}>View on Explorer</Text>
            <Icon name="explorer" size={15} color={C.link} />
          </Pressable>
        </FadeUp>
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Pressable
          onPress={() => {
            setDraft({ digits: String(Math.max(1, Math.round(usd))) })
            router.replace('/give')
          }}
          style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 56, borderRadius: 18, backgroundColor: pressed ? C.surface2 : C.surface })}
        >
          <Logo size={18} />
          <Text style={{ fontFamily: F.b, fontSize: 16, color: C.text }}>{r.role === 'receiver' ? 'Give back' : 'Give again'}</Text>
        </Pressable>
        <Btn title="Done" onPress={() => router.replace('/')} style={{ flex: 1 }} />
      </View>
    </Page>
  )
}
