import { Icon, type IconName } from '@/components/icons'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Linking, Pressable, Share, Text, View } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { Accelerometer } from 'expo-sensors'
import * as Haptics from 'expo-haptics'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated'
import QRCode from 'react-qr-code'
import { giftValue, paysOwner, verifyPacket } from '@/shared/gift'
import { checkEnvelope } from '@/shared/policy'
import { CLUSTERS, explorerTx } from '@/shared/tokens'
import { Attribution, Btn, C, Card, Check, H, HopPath, Screen, T, fmtAmount, fmtUsd, short } from '@/components/rp'
import { getState, packetLink, useEngine } from '@/lib/engine'

export default function EnvelopeDetails() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const r = useEngine((s) => s.packets[id])
  const wallet = useEngine((s) => s.wallet)
  const [showQr, setShowQr] = useState(false)
  const v = useMemo(() => (r ? verifyPacket(r.packet) : null), [r])
  if (!r || !v) {
    return (
      <Screen title="Details">
        <T>Not found.</T>
      </Screen>
    )
  }
  const link = packetLink(r.packet)
  return (
    <Screen title="Details" subtitle="What this phone checked, offline">
      <Opened r={r} v={v} wallet={wallet} />
      <Card>
        <H>Delivery</H>
        <HopPath hops={r.receipt?.route ?? r.packet.hopPath} receipt={r.receipt} pending />
        <Receipt r={r} />
      </Card>
      {r.status !== 'confirmed' ? (
        <Card>
          <H>Hand it over another way</H>
          <T small muted>The receiver (or anyone who will be online) can scan this or open the link. Only the receiver can be paid.</T>
          {showQr ? (
            <View style={{ alignItems: 'center', backgroundColor: '#fff', padding: 10, borderRadius: 16 }}>
              <QRCode value={link} size={280} level="L" />
            </View>
          ) : (
            <Btn title="Show envelope QR" kind="secondary" icon="qr-code-2" onPress={() => setShowQr(true)} />
          )}
          <Btn title="Share link" kind="secondary" icon="share" onPress={() => Share.share({ message: link }).catch(() => {})} />
        </Card>
      ) : null}
    </Screen>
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
        <Card style={{ alignItems: 'center', paddingVertical: 22 }}>
          <T style={{ color: C.goldSoft, fontWeight: '700' }}>{memo?.msg || 'Happy Lunar New Year!'}</T>
          <Text style={{ color: '#fff', fontSize: 38, fontWeight: '900', marginTop: 6 }}>
            {atTap ? `${fmtAmount(atTap.amount)} ${atTap.symbol}` : r.packet.meta.symbol}
          </Text>
          <Text style={{ color: C.gold, fontSize: 22, fontWeight: '800' }}>{atTap ? `worth ${fmtUsd(atTap.usd)} at the tap` : ''}</Text>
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
        <T small style={{ color: C.gold }}>Offline gifts are final only when settled.</T>
        {r.doubleSigned ? <Check pass={false} label="Double-signed" detail="Another envelope spends the same single-use nonce; only one can settle" /> : null}
        {v.flags.map((f) => <Check key={f} pass={false} label={f} />)}
        <Check pass={!v.gift?.errors?.length} label="Signed by the giver's wallet" detail={short(v.gift?.payer, 6)} />
        <Check pass={mine || r.role !== 'receiver'} label={r.role === 'receiver' ? 'Pays your wallet' : `Pays ${r.toName ?? 'the receiver'}`} detail={short(v.gift?.transfer?.destination, 6)} />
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
      <Check pass={rc.status === 'confirmed'} label={rc.status === 'confirmed' ? `Confirmed on ${CLUSTERS[(r.packet.cluster ?? 'devnet') as keyof typeof CLUSTERS].label}, slot ${rc.slot}` : `Failed: ${rc.err}`} detail={r.settledHere ? 'Submitted by this phone' : 'Submitted by a nearby phone'} />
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
