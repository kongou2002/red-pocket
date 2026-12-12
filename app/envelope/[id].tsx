import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Linking, Pressable, Text, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { MaterialIcons } from '@expo/vector-icons'
import { Accelerometer } from 'expo-sensors'
import * as Haptics from 'expo-haptics'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated'
import QRCode from 'react-qr-code'
import { giftValue, paysOwner, verifyPacket } from '@/shared/gift'
import { checkEnvelope } from '@/shared/policy'
import { CLUSTERS, explorerTx } from '@/shared/tokens'
import { Attribution, Btn, C, Card, Check, H, HopPath, Screen, T, fmtAmount, fmtUsd, short } from '@/components/rp'
import { markOpened, packetLink, useEngine } from '@/lib/engine'

export default function EnvelopeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const r = useEngine((s) => s.packets[id])
  const wallet = useEngine((s) => s.wallet)
  const [showQr, setShowQr] = useState(false)
  const v = useMemo(() => (r ? verifyPacket(r.packet) : null), [r])
  if (!r || !v) {
    return (
      <Screen title="Envelope">
        <T>Not found.</T>
        <Btn title="Back" onPress={() => router.back()} />
      </Screen>
    )
  }
  const closed = r.role === 'receiver' && !r.opened
  return (
    <Screen
      title={r.role === 'giver' ? `To ${r.packet.meta.to?.name ?? ''}` : `From ${r.packet.meta.from?.name ?? 'someone'}`}
      subtitle={r.role === 'relay' ? 'You are carrying this envelope for someone else' : undefined}
      right={
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <MaterialIcons name="close" size={28} color="#fff" />
        </Pressable>
      }
    >
      {closed ? <ShakeToOpen id={r.packet.id} /> : <Opened r={r} v={v} wallet={wallet} />}
      <Card>
        <H>Delivery</H>
        <HopPath hops={r.receipt?.route ?? r.packet.hopPath} receipt={r.receipt} pending />
        <Receipt r={r} />
      </Card>
      {r.role === 'giver' && r.status !== 'confirmed' ? (
        <Card>
          <H>Fallback: show as QR</H>
          <T small muted>If radios fail, the receiver can scan this. Anyone who carries it can only deliver it to the receiver.</T>
          {showQr ? (
            <View style={{ alignItems: 'center', backgroundColor: '#fff', padding: 8 }}>
              <QRCode value={packetLink(r.packet)} size={300} level="L" />
            </View>
          ) : (
            <Btn title="Show envelope QR" kind="ghost" icon="qr-code-2" onPress={() => setShowQr(true)} />
          )}
        </Card>
      ) : null}
    </Screen>
  )
}

function ShakeToOpen({ id }: { id: string }) {
  const wobble = useSharedValue(0)
  const scale = useSharedValue(1)
  const opening = useRef(false)
  const [level, setLevel] = useState(0)
  const open = () => {
    if (opening.current) return
    opening.current = true
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    scale.value = withSequence(withSpring(1.15), withTiming(0.0, { duration: 350, easing: Easing.in(Easing.quad) }))
    setTimeout(() => markOpened(id), 380)
  }
  useEffect(() => {
    Accelerometer.setUpdateInterval(80)
    let hits = 0
    let last = 0
    const sub = Accelerometer.addListener(({ x, y, z }) => {
      const g = Math.sqrt(x * x + y * y + z * z)
      setLevel(Math.min(1, Math.max(0, (g - 1) / 1.2)))
      if (g > 1.7) {
        const t = Date.now()
        hits = t - last < 1200 ? hits + 1 : 1
        last = t
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy)
        wobble.value = withSequence(withTiming(-12, { duration: 60 }), withTiming(12, { duration: 90 }), withTiming(0, { duration: 60 }))
        if (hits >= 2) open()
      }
    })
    return () => sub.remove()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${wobble.value}deg` }, { scale: scale.value }] }))
  return (
    <Card style={{ alignItems: 'center', paddingVertical: 28 }}>
      <Animated.View style={[{ width: 200, height: 270, borderRadius: 22, backgroundColor: C.red, alignItems: 'center', overflow: 'hidden', borderWidth: 3, borderColor: C.gold }, style]}>
        <View style={{ position: 'absolute', top: -120, width: 320, height: 220, borderRadius: 160, backgroundColor: C.redDark }} />
        <View style={{ marginTop: 78, width: 84, height: 84, borderRadius: 42, backgroundColor: C.gold, alignItems: 'center', justifyContent: 'center', borderWidth: 4, borderColor: '#E0A82E' }}>
          <Text style={{ fontSize: 40, fontWeight: '900', color: C.red }}>福</Text>
        </View>
        <Text style={{ color: C.goldSoft, fontWeight: '800', marginTop: 26, letterSpacing: 2 }}>RED POCKET</Text>
      </Animated.View>
      <H style={{ marginTop: 18 }}>Shake to open</H>
      <View style={{ width: 200, height: 8, borderRadius: 4, backgroundColor: C.line, overflow: 'hidden' }}>
        <View style={{ width: `${Math.round(level * 100)}%`, height: 8, backgroundColor: C.gold }} />
      </View>
      <Pressable onPress={open} hitSlop={10}>
        <T small muted style={{ marginTop: 8, textDecorationLine: 'underline' }}>
          Can't shake? Tap to open
        </T>
      </Pressable>
    </Card>
  )
}

function Opened({ r, v, wallet }: { r: any; v: ReturnType<typeof verifyPacket>; wallet: string | null }) {
  const snap = v.snapshot
  const atTap = snap ? giftValue(v.gift, snap) : null
  const entry = snap?.tokens?.[0]
  const exit = entry && atTap ? checkEnvelope(atTap.amount, entry, snap, Math.floor(Date.now() / 1000)) : null
  const mine = !!wallet && paysOwner(v.gift?.transfer, wallet)
  const memo = v.gift?.memo
  const scale = useSharedValue(0.6)
  useEffect(() => {
    scale.value = withSpring(1, { damping: 9 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const pop = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }))
  return (
    <>
      <Animated.View style={pop}>
        <Card tone="red" style={{ alignItems: 'center', paddingVertical: 22 }}>
          <T style={{ color: C.goldSoft, fontWeight: '700' }}>{memo?.msg || 'Happy Lunar New Year!'}</T>
          <Text style={{ color: '#fff', fontSize: 38, fontWeight: '900', marginTop: 6 }}>
            {atTap ? `${fmtAmount(atTap.amount)} ${atTap.symbol}` : r.packet.meta.symbol}
          </Text>
          <Text style={{ color: C.gold, fontSize: 22, fontWeight: '800' }}>{memo ? `worth ${fmtUsd(memo.usd)} at the tap` : ''}</Text>
          {memo ? <T small style={{ color: C.goldSoft }}>1 {atTap?.symbol ?? r.packet.meta.symbol} = ${memo.rateStr} (CoinGecko, committed in the memo)</T> : null}
          <T small style={{ color: C.goldSoft }}>
            {(r.packet.cluster ?? 'devnet') === 'devnet'
              ? `Devnet test asset, priced from the real ${atTap?.symbol ?? r.packet.meta.symbol} on CoinGecko`
              : `Real ${atTap?.symbol ?? r.packet.meta.symbol} on Solana Mainnet, priced on CoinGecko`}
          </T>
        </Card>
      </Animated.View>
      <Card>
        <H>Verified on this phone, offline</H>
        <Check pass={!v.gift?.errors?.length} label="Signed by the giver's wallet" detail={short(v.gift?.payer, 6)} />
        <Check pass={mine || r.role !== 'receiver'} label={r.role === 'receiver' ? 'Pays your wallet' : `Pays ${r.packet.meta.to?.name ?? 'the receiver'}`} detail={short(r.packet.meta.to?.wallet, 6)} />
        <Check pass={!!snap} label="CoinGecko snapshot signed by the Red Pocket API" detail={snap ? `fetched ${new Date(snap.fetchedAt * 1000).toLocaleTimeString()}` : undefined} />
        <Check pass={v.ok} label="Snapshot hash matches the memo inside the signed transaction" detail={memo ? `snap=${memo.snap.slice(0, 12)}… usd=${memo.usd.toFixed(2)} rate=${memo.rateStr}` : undefined} />
        <Check pass={!!v.gift?.nonceAccount} label="Single-use: durable nonce advances when it lands" detail={short(v.gift?.nonceAccount, 6)} />
      </Card>
      {exit && entry ? (
        <Card>
          <H>Can you sell it?</H>
          <Check pass={exit.giftable} label="Exit side depth" detail={`$${Math.round(entry.exitSideLiquidityUsd).toLocaleString('en-US')} of ${entry.exitSymbol} in ${entry.poolName} (${entry.dex})`} />
          <Check pass={exit.withinCap} label="Modeled sell impact" detail={`${(exit.modeledImpact * 100).toFixed(4)}% for this amount (cap 5%)`} />
          {entry.volume24hUsd != null ? <T small muted>24h volume ${Math.round(entry.volume24hUsd).toLocaleString('en-US')} · {entry.sells24h} sells</T> : null}
        </Card>
      ) : null}
      <Attribution fetchedAt={snap?.fetchedAt} />
    </>
  )
}

function Receipt({ r }: { r: any }) {
  const rc = r.receipt
  if (!rc) {
    return (
      <T small muted>
        {r.status === 'submitting' ? `Submitting to Solana ${CLUSTERS[(r.packet.cluster ?? 'devnet') as keyof typeof CLUSTERS].label}…` : 'Waiting for a phone with internet. The envelope keeps hopping until one is found.'}
      </T>
    )
  }
  const delta = rc.valueAtSettlement ? rc.valueAtSettlement.usd - rc.valueAtTap.usd : null
  return (
    <View style={{ gap: 6 }}>
      <Check pass={rc.status === 'confirmed'} label={rc.status === 'confirmed' ? `Confirmed on ${CLUSTERS[(r.packet.cluster ?? 'devnet') as keyof typeof CLUSTERS].label}, slot ${rc.slot}` : `Failed: ${rc.err}`} detail={`Submitted by ${rc.submittedBy.name}`} />
      <T small>Value at tap: {fmtUsd(rc.valueAtTap.usd)} at ${rc.valueAtTap.rate} (CoinGecko, {new Date(rc.valueAtTap.fetchedAt * 1000).toLocaleTimeString()})</T>
      {rc.valueAtSettlement ? (
        <T small>
          Value at settlement: {fmtUsd(rc.valueAtSettlement.usd)} at ${Number(rc.valueAtSettlement.rate.toPrecision(8))} (CoinGecko, {new Date(rc.valueAtSettlement.fetchedAt * 1000).toLocaleTimeString()})
          {delta != null ? `  ${delta >= 0 ? '+' : '-'}$${Math.abs(delta).toFixed(2)}` : ''}
        </T>
      ) : null}
      <Pressable onPress={() => Linking.openURL(explorerTx(rc.signature, r.packet.cluster ?? 'devnet'))}>
        <T small style={{ color: C.red, textDecorationLine: 'underline' }}>
          {short(rc.signature, 10)} · open in Solana Explorer
        </T>
      </Pressable>
      <Attribution fetchedAt={rc.valueAtSettlement?.fetchedAt} />
    </View>
  )
}
