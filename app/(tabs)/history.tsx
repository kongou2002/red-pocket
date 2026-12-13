// Every envelope this phone has given, received or carried, newest first, with the queue of unsettled ones on top.
import React, { useMemo } from 'react'
import { Pressable, View } from 'react-native'
import { router } from 'expo-router'
import { MaterialIcons } from '@expo/vector-icons'
import { C, Card, H, HopPath, Screen, T, fmtUsd, useTick } from '@/components/rp'
import { useEngine, type PacketRecord } from '@/lib/engine'
import { giftValue, verifyPacket } from '@/shared/gift'

const ROLE = {
  giver: { label: 'Sent', icon: 'call-made' },
  receiver: { label: 'Received', icon: 'call-received' },
  relay: { label: 'Carried', icon: 'swap-horiz' },
} as const

function when(ms: number) {
  const d = new Date(ms)
  return `${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
}

function usdOf(r: PacketRecord) {
  try {
    // amount x signed snapshot rate, never the sender's memo label
    const v = verifyPacket(r.packet)
    const value = v.snapshot ? giftValue(v.gift, v.snapshot) : null
    return value ? fmtUsd(value.usd) : ''
  } catch {
    return ''
  }
}

function Row({ r }: { r: PacketRecord }) {
  const role = ROLE[r.role]
  const other = r.role === 'giver' ? `to ${r.packet.meta.to?.name ?? '?'}` : r.role === 'receiver' ? `from ${r.packet.meta.from?.name ?? '?'}` : 'for someone nearby'
  const color = r.status === 'confirmed' ? C.green : r.status === 'failed' ? C.red : C.amber
  const status = r.status === 'confirmed' ? 'settled' : r.status === 'failed' ? 'failed' : r.status === 'submitting' ? 'settling…' : 'waiting for internet'
  return (
    <Pressable onPress={() => router.push(`/envelope/${r.packet.id}`)} style={{ gap: 6, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: C.line }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <MaterialIcons name={role.icon} size={20} color={C.red} />
        <T bold style={{ flex: 1 }}>
          {role.label} {usdOf(r)} {r.packet.meta.symbol} {other}
        </T>
        <T small bold style={{ color }}>
          {status}
        </T>
      </View>
      <T small muted>
        {when(r.firstSeen)} · {(r.packet.cluster ?? 'devnet') === 'devnet' ? 'Devnet' : 'Mainnet'}
        {r.receipt?.slot ? ` · slot ${r.receipt.slot}` : ''}
      </T>
      <HopPath hops={r.receipt?.route ?? r.packet.hopPath} receipt={r.receipt} pending />
    </Pressable>
  )
}

export default function HistoryScreen() {
  useTick(15_000)
  const packetMap = useEngine((s) => s.packets)
  const online = useEngine((s) => s.online)
  const all = useMemo(() => Object.values(packetMap).sort((a, b) => b.firstSeen - a.firstSeen), [packetMap])
  const queue = all.filter((r) => r.status === 'carrying' || r.status === 'submitting')
  return (
    <Screen title="History" subtitle="Everything this phone gave, received or carried.">
      <Card tone={queue.length ? 'gold' : undefined}>
        <H>Queue</H>
        <T small>
          {queue.length === 0
            ? 'Nothing waiting. Every envelope here has settled or failed.'
            : `${queue.length} envelope${queue.length > 1 ? 's' : ''} waiting. ${online ? 'Settling now.' : 'They settle as soon as this phone, or any phone they reach, is online. Safe across app restarts.'}`}
        </T>
      </Card>
      <Card>
        <H>All envelopes ({all.length})</H>
        {all.length === 0 ? <T muted>No envelopes yet. Give one from the Give tab, or turn on Ready to receive.</T> : null}
        {all.map((r) => (
          <Row key={r.packet.id} r={r} />
        ))}
      </Card>
    </Screen>
  )
}
