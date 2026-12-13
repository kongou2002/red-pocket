// Activity: every envelope this phone gave, received or carried, by day. "On Solana" only with a verified receipt;
// everything else is pending and pulses gold.
import React, { useEffect, useMemo, useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { router } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming, Easing } from 'react-native-reanimated'
import { Envelope, useReduceMotion } from '@/components/art'
import { C, F, useTick } from '@/components/rp'
import { TAB_SPACE } from '@/components/tabbar'
import { useEngine, type HostPocket, type PacketRecord } from '@/lib/engine'
import { fmtQty, lookOf } from '@/lib/holdings'
import { giftValue, verifyPacket } from '@/shared/gift'

type Tab = 'All' | 'Received' | 'Sent' | 'Pockets'

function Pulse({ children }: { children: React.ReactNode }) {
  const reduce = useReduceMotion()
  const o = useSharedValue(1)
  useEffect(() => {
    if (!reduce) o.value = withRepeat(withTiming(0.4, { duration: 800, easing: Easing.inOut(Easing.sin) }), -1, true)
  }, [reduce, o])
  const st = useAnimatedStyle(() => ({ opacity: o.value }))
  return <Animated.View style={st}>{children}</Animated.View>
}

function dayOf(ms: number) {
  const d = new Date(ms)
  const today = new Date()
  const y = new Date(Date.now() - 86_400_000)
  if (d.toDateString() === today.toDateString()) return 'Today'
  if (d.toDateString() === y.toDateString()) return 'Yesterday'
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

function view(r: PacketRecord) {
  let qty = 0
  let usd = 0
  try {
    const v = verifyPacket(r.packet)
    const g = v.snapshot ? giftValue(v.gift, v.snapshot) : null
    if (g) {
      qty = g.amount
      usd = g.usd
    }
  } catch {}
  const sym = r.packet.meta.symbol ?? ''
  const settled = r.receipt?.status === 'confirmed' // receipts are stored only when verified
  const failed = r.receipt?.status === 'failed'
  const from = r.packet.meta.from?.name ?? 'Someone'
  const title =
    r.role === 'receiver'
      ? r.pocketKind === 'payout'
        ? `${from}'s lucky pocket`
        : `${from} gave you`
      : r.role === 'giver'
        ? r.pocketKind === 'chip'
          ? `Chipped in · ${r.toName ?? 'a pocket'}`
          : `You gave ${r.toName ?? 'someone'}`
        : 'Carried for someone nearby'
  const sign = r.role === 'receiver' ? '+' : r.role === 'giver' ? '−' : ''
  const status = settled ? '✓ On Solana' : failed ? 'Failed' : r.doubleSigned ? 'Double-signed' : r.status === 'submitting' ? 'Settling now' : r.hint ? 'Reported · checking' : 'Waiting for relay'
  return { qty, usd, sym, settled, failed, title, sign, status }
}

export default function Activity() {
  useTick(30_000)
  const packetMap = useEngine((s) => s.packets)
  const [tab, setTab] = useState<Tab>('All')
  const pocketMap = useEngine((s) => s.pockets)
  // Payouts this phone signed for its own pockets are grouped into one row per pocket (open it for the details).
  const items = useMemo(() => {
    const out: ({ kind: 'packet'; at: number; r: PacketRecord } | { kind: 'host'; at: number; pk: HostPocket })[] = []
    for (const r of Object.values(packetMap)) if (!(r.role === 'giver' && r.pocketKind === 'payout' && pocketMap[r.pocket ?? ''])) out.push({ kind: 'packet', at: r.firstSeen, r })
    for (const pk of Object.values(pocketMap)) out.push({ kind: 'host', at: pk.createdAt, pk })
    return out.sort((a, b) => b.at - a.at)
  }, [packetMap, pocketMap])
  const all = Object.values(packetMap)
  const waiting = all.filter((r) => r.role !== 'relay' && r.receipt?.status !== 'confirmed' && r.receipt?.status !== 'failed').length
  const list = items.filter((it) =>
    it.kind === 'host'
      ? tab === 'All' || tab === 'Pockets'
      : tab === 'All' || (tab === 'Received' && it.r.role === 'receiver') || (tab === 'Sent' && it.r.role === 'giver') || (tab === 'Pockets' && !!it.r.pocket),
  )
  let last = ''
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={{ paddingHorizontal: 20, paddingTop: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }}>
          <Text style={{ fontFamily: F.xb, fontSize: 22, letterSpacing: -0.4, color: C.text }}>Activity</Text>
          {waiting ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 999, backgroundColor: 'rgba(242,193,78,0.12)' }}>
              <Pulse>
                <View style={{ width: 7, height: 7, borderRadius: 999, backgroundColor: C.gold }} />
              </Pulse>
              <Text style={{ fontFamily: F.sb, fontSize: 12, color: C.gold }}>{waiting} waiting</Text>
            </View>
          ) : null}
        </View>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
          {(['All', 'Received', 'Sent', 'Pockets'] as Tab[]).map((l) => (
            <Pressable key={l} onPress={() => setTab(l)} style={{ minHeight: 36, paddingHorizontal: 14, borderRadius: 999, justifyContent: 'center', backgroundColor: l === tab ? C.text : C.surface }}>
              <Text style={{ fontFamily: F.b, fontSize: 13, color: l === tab ? C.bg : C.text }}>{l}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: TAB_SPACE }}>
        {list.length === 0 ? (
          <Text style={{ fontFamily: F.sb, fontSize: 13, color: C.muted, marginTop: 24 }}>
            {tab === 'Pockets' ? 'No lucky pockets yet.' : 'Nothing here yet. Give one from Home, or open Receive when someone wants to give you one.'}
          </Text>
        ) : null}
        {list.map((it) => {
          const day = dayOf(it.at)
          const header = day !== last ? day : null
          last = day
          if (it.kind === 'host') return <HostRow key={it.pk.id} pk={it.pk} header={header} packets={packetMap} />
          const r = it.r
          const v = view(r)
          const look = lookOf(v.sym)
          const statusText = (
            <Text style={{ fontFamily: F.sb, fontSize: 12, color: v.settled ? C.successSoft : v.failed || r.doubleSigned ? C.link : C.gold }}>{v.status}</Text>
          )
          return (
            <View key={r.packet.id}>
              {header ? <Text style={{ fontFamily: F.b, fontSize: 12, color: '#6E625F', paddingTop: 14, paddingBottom: 6 }}>{header}</Text> : null}
              <Pressable
                onPress={() => router.push(r.role === 'receiver' && r.pocketKind === 'payout' && r.pocket ? `/pocket/${r.pocket}` : `/envelope/${r.packet.id}`)}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, borderBottomWidth: 1, borderBottomColor: C.surface, opacity: pressed ? 0.7 : 1 })}
              >
                <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: look.color, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontFamily: F.xb, fontSize: 16, color: C.bg }}>{look.glyph}</Text>
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  <Text numberOfLines={1} style={{ fontFamily: F.b, fontSize: 15, color: C.text }}>
                    {v.title}
                  </Text>
                  {v.settled || v.failed ? statusText : <Pulse>{statusText}</Pulse>}
                </View>
                <View style={{ alignItems: 'flex-end', gap: 3 }}>
                  <Text style={{ fontFamily: F.b, fontSize: 14, color: r.role === 'receiver' ? C.successSoft : C.text, fontVariant: ['tabular-nums'] }}>
                    {v.sign}
                    {fmtQty(v.qty, v.sym)}
                  </Text>
                  <Text style={{ fontFamily: F.sb, fontSize: 12, color: C.muted, fontVariant: ['tabular-nums'] }}>${v.usd.toFixed(2)}</Text>
                </View>
              </Pressable>
            </View>
          )
        })}
      </ScrollView>
    </SafeAreaView>
  )
}

function HostRow({ pk, header, packets }: { pk: HostPocket; header: string | null; packets: Record<string, PacketRecord> }) {
  const live = pk.status === 'live'
  const pending = pk.claims.filter((c) => packets[c.packetId]?.receipt?.status !== 'confirmed').length
  const total = Number(pk.totalRaw) / 10 ** pk.decimals
  const meme = !['SOL', 'USDC'].includes(pk.symbol)
  const status = live ? (pending ? `Live · ${pending} waiting for relay` : 'Live') : pending ? `Ended · ${pending} waiting for relay` : '✓ Ended · on Solana'
  const statusText = <Text style={{ fontFamily: F.sb, fontSize: 12, color: live || pending ? C.gold : C.successSoft }}>{status}</Text>
  return (
    <View>
      {header ? <Text style={{ fontFamily: F.b, fontSize: 12, color: '#6E625F', paddingTop: 14, paddingBottom: 6 }}>{header}</Text> : null}
      <Pressable
        onPress={() => router.push(`/host/${pk.id}`)}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, borderBottomWidth: 1, borderBottomColor: C.surface, opacity: pressed ? 0.7 : 1 })}
      >
        <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: C.red, alignItems: 'center', justifyContent: 'center' }}>
          <Envelope w={20} h={26} color="#FFFFFF" flap="#FFD7D8" />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <Text numberOfLines={1} style={{ fontFamily: F.b, fontSize: 15, color: C.text }}>
            Your lucky pocket
          </Text>
          {live ? <Pulse>{statusText}</Pulse> : statusText}
        </View>
        <View style={{ alignItems: 'flex-end', gap: 3 }}>
          <Text style={{ fontFamily: F.b, fontSize: 14, color: C.text, fontVariant: ['tabular-nums'] }}>
            {pk.claims.length} of {pk.n} opened
          </Text>
          <Text style={{ fontFamily: F.sb, fontSize: 12, color: C.muted, fontVariant: ['tabular-nums'] }}>{meme ? fmtQty(total, pk.symbol) : `$${pk.totalUsd.toFixed(2)}`}</Text>
        </View>
      </Pressable>
    </View>
  )
}
