// Red Pocket UI kit: Lunar New Year red and gold, big touch targets, honest status labels.
import { MaterialIcons } from '@expo/vector-icons'
import React, { PropsWithChildren, useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextStyle, View, ViewStyle } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useEngine, type Hop, type Receipt } from '@/lib/engine'

export const C = {
  red: '#B3121F',
  redDark: '#7E0A14',
  gold: '#F2C14E',
  goldSoft: '#FCE9B6',
  paper: '#FFF8EE',
  ink: '#2A1A12',
  muted: '#8A7466',
  line: '#EADCCB',
  green: '#1E8E4E',
  amber: '#C77700',
  white: '#FFFFFF',
}

export function fmtUsd(v: number | null | undefined) {
  if (v == null || !Number.isFinite(v)) return '-'
  if (Math.abs(v) >= 1) return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  return `$${Number(v.toPrecision(4))}`
}
export function fmtAmount(v: number, max = 4) {
  if (!Number.isFinite(v)) return '∞'
  if (v >= 1000) return Math.round(v).toLocaleString('en-US')
  return v.toLocaleString('en-US', { maximumFractionDigits: max })
}
export function ago(unixSec: number) {
  const s = Math.max(0, Math.floor(Date.now() / 1000 - unixSec))
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  return `${(s / 3600).toFixed(1)} h ago`
}
export function short(s?: string | null, n = 4) {
  return s ? `${s.slice(0, n)}…${s.slice(-n)}` : ''
}

/** Re-render every few seconds so "x min ago" labels stay true. */
export function useTick(ms = 5000) {
  const [, setT] = useState(0)
  useEffect(() => {
    const i = setInterval(() => setT((t) => t + 1), ms)
    return () => clearInterval(i)
  }, [ms])
}

export function Screen({ title, subtitle, children, right }: PropsWithChildren<{ title: string; subtitle?: string; right?: React.ReactNode }>) {
  return (
    <View style={{ flex: 1, backgroundColor: C.paper }}>
      <View style={{ backgroundColor: C.red }}>
        <SafeAreaView edges={['top']}>
          <View style={s.header}>
            <View style={{ flex: 1 }}>
              <Text style={s.title}>{title}</Text>
              {subtitle ? <Text style={s.subtitle}>{subtitle}</Text> : null}
            </View>
            {right}
          </View>
          <StatusStrip />
        </SafeAreaView>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40, gap: 14 }} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
    </View>
  )
}

/** Always-visible truth about connectivity and transport. */
export function StatusStrip() {
  const online = useEngine((st) => st.online)
  const transport = useEngine((st) => st.settings.transport)
  const tStatus = useEngine((st) => st.transportStatus)
  const peers = useEngine((st) => st.peers.length)
  const name = useEngine((st) => st.me.name)
  const cluster = useEngine((st) => st.settings.cluster)
  return (
    <View style={s.strip}>
      <Pill color={cluster === 'mainnet-beta' ? '#0B7A3B' : '#5B3FA0'} text={cluster === 'mainnet-beta' ? 'Mainnet' : 'Devnet'} icon="public" />
      <Pill color={online ? C.green : C.amber} text={online ? 'Online' : 'Offline'} icon={online ? 'cloud-done' : 'cloud-off'} />
      <Pill
        color={transport === 'sim' ? '#5B3FA0' : C.redDark}
        text={transport === 'sim' ? `Simulated radio · ${tStatus} · ${peers} near` : transport === 'nearby' ? `Nearby · ${tStatus} · ${peers} near` : 'Radio off'}
        icon={transport === 'sim' ? 'settings-input-antenna' : 'bluetooth'}
      />
      <Pill color={C.redDark} text={name} icon="smartphone" />
    </View>
  )
}

export function Pill({ text, color, icon }: { text: string; color: string; icon?: keyof typeof MaterialIcons.glyphMap }) {
  return (
    <View style={[s.pill, { backgroundColor: color }]}>
      {icon ? <MaterialIcons name={icon} size={13} color="#fff" /> : null}
      <Text style={s.pillText} numberOfLines={1}>
        {text}
      </Text>
    </View>
  )
}

export function Card({ children, style, tone }: PropsWithChildren<{ style?: ViewStyle; tone?: 'gold' | 'red' }>) {
  return (
    <View
      style={[
        s.card,
        tone === 'gold' && { backgroundColor: C.goldSoft, borderColor: C.gold },
        tone === 'red' && { backgroundColor: C.red, borderColor: C.redDark },
        style,
      ]}
    >
      {children}
    </View>
  )
}

export function H({ children, style }: PropsWithChildren<{ style?: TextStyle }>) {
  return <Text style={[s.h, style]}>{children}</Text>
}
export function T({ children, style, muted, small, bold }: PropsWithChildren<{ style?: TextStyle; muted?: boolean; small?: boolean; bold?: boolean }>) {
  return <Text style={[s.t, muted && { color: C.muted }, small && { fontSize: 12.5 }, bold && { fontWeight: '700' }, style]}>{children}</Text>
}

export function Btn({
  title,
  onPress,
  kind = 'primary',
  icon,
  busy,
  disabled,
  big,
}: {
  title: string
  onPress: () => void
  kind?: 'primary' | 'gold' | 'ghost'
  icon?: keyof typeof MaterialIcons.glyphMap
  busy?: boolean
  disabled?: boolean
  big?: boolean
}) {
  const bg = kind === 'primary' ? C.red : kind === 'gold' ? C.gold : 'transparent'
  const fg = kind === 'primary' ? '#fff' : kind === 'gold' ? C.ink : C.red
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [
        s.btn,
        { backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.8 : 1 },
        kind === 'ghost' && { borderWidth: 1.5, borderColor: C.red },
        big && { paddingVertical: 18 },
      ]}
    >
      {busy ? <ActivityIndicator color={fg} /> : icon ? <MaterialIcons name={icon} size={big ? 26 : 20} color={fg} /> : null}
      <Text style={[s.btnText, { color: fg }, big && { fontSize: 19 }]}>{title}</Text>
    </Pressable>
  )
}

export function Chip({ label, active, onPress, sub }: { label: string; active?: boolean; onPress: () => void; sub?: string }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, active && { backgroundColor: C.red, borderColor: C.red }]}>
      <Text style={[s.chipText, active && { color: '#fff' }]}>{label}</Text>
      {sub ? <Text style={[s.chipSub, active && { color: C.goldSoft }]}>{sub}</Text> : null}
    </Pressable>
  )
}

export function Check({ pass, label, detail }: { pass: boolean; label: string; detail?: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
      <MaterialIcons name={pass ? 'check-circle' : 'cancel'} size={18} color={pass ? C.green : C.red} style={{ marginTop: 1 }} />
      <View style={{ flex: 1 }}>
        <T bold small>
          {label}
        </T>
        {detail ? <T small muted>{detail}</T> : null}
      </View>
    </View>
  )
}

/** "Data by CoinGecko API" + snapshot age and where the prices came from. */
export function Attribution({ fetchedAt, via }: { fetchedAt?: number | null; via?: string | null }) {
  useTick()
  return (
    <View style={s.attr}>
      <MaterialIcons name="insights" size={14} color={C.muted} />
      <Text style={s.attrText}>
        Data by CoinGecko API{fetchedAt ? ` · rate from ${ago(fetchedAt)}` : ''}
        {via ? ` · received via mesh from ${via}` : ''}
      </Text>
    </View>
  )
}

/** Giver → Bao (offline) → Chi (online) → Solana → back */
export function HopPath({ hops, receipt, pending }: { hops: Pick<Hop, 'peer' | 'name' | 'online'>[]; receipt?: Receipt; pending?: boolean }) {
  const confirmed = receipt?.status === 'confirmed'
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4 }}>
      {hops.map((h, i) => (
        <React.Fragment key={`${h.peer}-${i}`}>
          {i > 0 ? <MaterialIcons name="arrow-forward" size={14} color={C.muted} /> : null}
          <View style={[s.hop, { borderColor: h.online ? C.green : C.amber }]}>
            <Text style={s.hopName}>{h.name}</Text>
            <Text style={[s.hopState, { color: h.online ? C.green : C.amber }]}>{h.online ? 'online' : 'offline'}</Text>
          </View>
        </React.Fragment>
      ))}
      <MaterialIcons name="arrow-forward" size={14} color={C.muted} />
      <View style={[s.hop, { borderColor: confirmed ? C.green : receipt ? C.red : C.line, backgroundColor: confirmed ? '#E7F6EC' : '#fff' }]}>
        <Text style={s.hopName}>Solana</Text>
        <Text style={[s.hopState, { color: confirmed ? C.green : receipt ? C.red : C.muted }]}>
          {confirmed ? `slot ${receipt?.slot}` : receipt ? 'failed' : pending ? 'waiting' : '…'}
        </Text>
      </View>
      {receipt ? (
        <>
          <MaterialIcons name="undo" size={14} color={C.green} />
          <Text style={{ color: C.green, fontWeight: '700', fontSize: 12 }}>receipt back via {receipt.route.slice(0, -1).reverse().map((r) => r.name).join(' → ') || 'direct'}</Text>
        </>
      ) : null}
    </View>
  )
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 10, paddingBottom: 6 },
  title: { color: '#fff', fontSize: 26, fontWeight: '800', letterSpacing: 0.3 },
  subtitle: { color: C.goldSoft, fontSize: 13.5, marginTop: 2 },
  strip: { flexDirection: 'row', gap: 6, paddingHorizontal: 16, paddingBottom: 12, flexWrap: 'wrap' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99 },
  pillText: { color: '#fff', fontSize: 11.5, fontWeight: '700' },
  card: { backgroundColor: '#fff', borderRadius: 18, padding: 16, borderWidth: 1, borderColor: C.line, gap: 10 },
  h: { fontSize: 17, fontWeight: '800', color: C.ink },
  t: { fontSize: 14.5, color: C.ink, lineHeight: 20 },
  btn: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', paddingVertical: 13, paddingHorizontal: 18, borderRadius: 14 },
  btnText: { fontSize: 16, fontWeight: '800' },
  chip: { borderWidth: 1.5, borderColor: C.line, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: '#fff', alignItems: 'center' },
  chipText: { fontWeight: '800', color: C.ink, fontSize: 14 },
  chipSub: { fontSize: 11, color: C.muted, marginTop: 1 },
  attr: { flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', paddingVertical: 6 },
  attrText: { color: C.muted, fontSize: 12, textAlign: 'center' },
  hop: { borderWidth: 1.5, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 4, backgroundColor: '#fff', alignItems: 'center' },
  hopName: { fontWeight: '800', fontSize: 12.5, color: C.ink },
  hopState: { fontSize: 10.5, fontWeight: '700' },
})
