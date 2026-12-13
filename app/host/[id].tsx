// Host live view (14): how much of the pocket went out, who opened what (ranked), and whether each share is on
// Solana yet (verified receipts only). End returns the rest to the host's wallet and reveals the draw seed.
import React, { useEffect, useRef, useState } from 'react'
import { Alert, Linking, ScrollView, Text, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import * as Haptics from 'expo-haptics'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated'
import { CountUp, useReduceMotion } from '@/components/art'
import { Icon } from '@/components/icons'
import { BackButton, Btn, C, F, Page } from '@/components/rp'
import { endPocket, useEngine } from '@/lib/engine'
import { fmtQty } from '@/lib/holdings'
import { friendlyError } from '@/lib/wallet'
import { explorerTx } from '@/shared/tokens'

function LiveDot() {
  const reduce = useReduceMotion()
  const o = useSharedValue(1)
  useEffect(() => {
    if (!reduce) o.value = withRepeat(withTiming(0.35, { duration: 600, easing: Easing.inOut(Easing.sin) }), -1, true)
  }, [reduce, o])
  const st = useAnimatedStyle(() => ({ opacity: o.value }))
  return <Animated.View style={[{ width: 7, height: 7, borderRadius: 999, backgroundColor: C.red }, st]} />
}

export default function HostView() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const pk = useEngine((s) => s.pockets[id])
  const packets = useEngine((s) => s.packets)
  const online = useEngine((s) => s.online)
  const [busy, setBusy] = useState(false)
  const count = pk?.claims.length ?? 0
  const prev = useRef(count)
  useEffect(() => {
    if (count > prev.current) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
    prev.current = count
  }, [count])
  if (!pk) {
    return (
      <Page>
        <BackButton />
        <Text style={{ fontFamily: F.b, color: C.text, marginTop: 20 }}>Pocket not found.</Text>
      </Page>
    )
  }
  const givenRaw = pk.claims.reduce((a, c) => a + Number(c.amountRaw), 0)
  const given = givenRaw / 10 ** pk.decimals
  const total = Number(pk.totalRaw) / 10 ** pk.decimals
  const givenUsd = pk.claims.reduce((a, c) => a + c.usd, 0)
  const ranked = [...pk.claims].sort((a, b) => Number(b.amountRaw) - Number(a.amountRaw))
  const best = ranked[0]?.packetId
  const chips = Object.values(packets).filter((r) => r.pocket === id && r.pocketKind === 'chip')
  const meme = !['SOL', 'USDC'].includes(pk.symbol)

  const end = () =>
    Alert.alert('End the pocket?', 'Unopened shares go back to your wallet. Shares already opened still arrive.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'End · refund rest',
        style: 'destructive',
        onPress: async () => {
          setBusy(true)
          try {
            await endPocket(id)
          } catch (e) {
            Alert.alert('Could not end the pocket', friendlyError(e))
          } finally {
            setBusy(false)
          }
        },
      },
    ])

  return (
    <Page style={{ paddingBottom: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }}>
        <BackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/pockets'))} />
        <Text style={{ fontFamily: F.xb, fontSize: 17, color: C.text }}>Your pocket</Text>
        {pk.status === 'live' ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 999, backgroundColor: 'rgba(229,54,59,0.12)' }}>
            <LiveDot />
            <Text style={{ fontFamily: F.b, fontSize: 12, color: C.red }}>Live</Text>
          </View>
        ) : (
          <Text style={{ fontFamily: F.b, fontSize: 12, color: C.muted }}>Ended</Text>
        )}
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: 12 }}>
        <View style={{ alignItems: 'center', gap: 8, paddingTop: 30, paddingBottom: 22 }}>
          <Text style={{ fontFamily: F.sb, fontSize: 14, color: C.muted }}>Given out</Text>
          {meme ? (
            <Text style={{ fontFamily: F.xb, fontSize: 52, letterSpacing: -2, color: C.text }}>
              {fmtQty(given)}
              <Text style={{ fontSize: 20 }}> {pk.symbol}</Text>
            </Text>
          ) : (
            <CountUp to={givenUsd} style={{ fontFamily: F.xb, fontSize: 52, letterSpacing: -2, color: C.text }} />
          )}
          <Text style={{ fontFamily: F.sb, fontSize: 14, color: C.muted, fontVariant: ['tabular-nums'] }}>
            of {fmtQty(total, pk.symbol)} · ≈ ${givenUsd.toFixed(2)} of ${pk.totalUsd}
          </Text>
        </View>

        <View style={{ backgroundColor: C.surface, borderRadius: 22, paddingTop: 16, paddingHorizontal: 16, paddingBottom: 6, gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ fontFamily: F.b, fontSize: 14, color: C.text }}>
              {count} of {pk.n} opened
            </Text>
            <Text style={{ fontFamily: F.sb, fontSize: 12, color: C.muted }}>{pk.split === 'lucky' ? 'Lucky split' : 'Equal split'}</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 5 }}>
            {Array.from({ length: pk.n }, (_, i) => (
              <View key={i} style={{ flex: 1, height: 5, borderRadius: 5, backgroundColor: i < count ? (i === 0 ? C.gold : C.red) : C.line }} />
            ))}
          </View>
          <View>
            {ranked.map((c) => {
              const r = packets[c.packetId]
              const settled = r?.receipt?.status === 'confirmed'
              const isBest = c.packetId === best && pk.split === 'lucky'
              return (
                <View key={c.packetId} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, borderTopWidth: 1, borderTopColor: C.surface2 }}>
                  <View style={{ width: 34, height: 34, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: isBest ? C.gold : C.surface2 }}>
                    <Text style={{ fontFamily: F.xb, fontSize: 13, color: isBest ? C.bg : C.text }}>{c.name.charAt(0).toUpperCase()}</Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={{ fontFamily: F.b, fontSize: 14, color: C.text }}>{c.name}</Text>
                      {isBest ? <Icon name="crown" size={14} weight="fill" color={C.gold} /> : null}
                    </View>
                    <Text style={{ fontFamily: F.sb, fontSize: 12, color: settled ? C.successSoft : C.gold }}>{settled ? '✓ On Solana' : r?.hint ? 'Reported · checking' : 'Waiting for relay'}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 2 }}>
                    <Text style={{ fontFamily: F.b, fontSize: 14, color: isBest ? C.gold : C.text, fontVariant: ['tabular-nums'] }}>{fmtQty(Number(c.amountRaw) / 10 ** pk.decimals)}</Text>
                    <Text style={{ fontFamily: F.sb, fontSize: 12, color: C.muted, fontVariant: ['tabular-nums'] }}>${c.usd.toFixed(2)}</Text>
                  </View>
                </View>
              )
            })}
            {Array.from({ length: Math.max(0, pk.n - count) }, (_, i) => (
              <View key={`w${i}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, borderTopWidth: 1, borderTopColor: C.surface2 }}>
                <View style={{ width: 34, height: 34, borderRadius: 999, borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.line }} />
                <Text style={{ fontFamily: F.b, fontSize: 14, color: '#6E625F' }}>{pk.status === 'ended' ? 'Not opened · back to you' : 'Waiting…'}</Text>
              </View>
            ))}
          </View>
        </View>
        {chips.length ? (
          <Text style={{ fontFamily: F.sb, fontSize: 12, color: C.muted, marginTop: 12, textAlign: 'center' }}>
            {chips.length} chip-in{chips.length > 1 ? 's' : ''} to your pocket · you get them when it ends
          </Text>
        ) : null}
        {pk.endSig ? (
          <View style={{ alignItems: 'center', gap: 10, marginTop: 16 }}>
            <Text style={{ fontFamily: F.sb, fontSize: 12, color: C.muted, textAlign: 'center' }}>The rest went back to your wallet. The draw seed is now public, so anyone can check the split.</Text>
            <Btn title="View on Explorer" kind="secondary" icon="explorer" onPress={() => Linking.openURL(explorerTx(pk.endSig!, pk.cluster))} />
          </View>
        ) : null}
      </ScrollView>

      {pk.status === 'live' ? (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {online ? (
            <Btn title="Share link" icon="share" onPress={() => router.push(`/share/${id}`)} style={{ flex: 1 }} />
          ) : (
            <Btn title="Hold phones" kind="secondary" icon="keyboard-double-arrow-right" onPress={() => router.navigate('/pockets')} style={{ flex: 1 }} />
          )}
          <Btn title={online ? 'End · refund rest' : 'End (needs internet)'} kind={online ? 'secondary' : 'primary'} busy={busy} disabled={!online} onPress={end} style={{ flex: 1 }} />
        </View>
      ) : (
        <Btn title="Done" onPress={() => router.replace('/')} />
      )}
    </Page>
  )
}
