// Red Pocket UI kit: dark and bold, one primary action per screen, little text. Inter 400-800, radii 18/22/999.
import { Icon, type IconName } from './icons'
import { router } from 'expo-router'
import React, { PropsWithChildren, createContext, useContext, useEffect, useState } from 'react'
import { ActivityIndicator, Keyboard, Pressable, ScrollView, StyleSheet, Text, TextStyle, View, ViewStyle } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import Svg, { Circle, Path, Rect } from 'react-native-svg'
import { radioIssueOf } from '@/lib/transport-nearby'
import { useEngine, type Hop, type Receipt } from '@/lib/engine'

export const C = {
  bg: '#0E0B0C',
  surface: '#1B1416',
  surface2: '#241B1D',
  line: '#3A2D30',
  text: '#F7F2F0',
  muted: '#9C8E8A',
  red: '#E5363B',
  redPressed: '#B5232A',
  redDeep: '#7A1C20',
  flap: '#C92A30',
  gold: '#F2C14E',
  success: '#2BB85C',
  successSoft: '#7FD49A',
  link: '#FF5A5F',
  white: '#FFFFFF',
  // older names kept for the detail screens
  redDark: '#B5232A',
  goldSoft: '#F2C14E',
  paper: '#0E0B0C',
  ink: '#F7F2F0',
  green: '#2BB85C',
  amber: '#F2C14E',
}

/** Inter is embedded at build time (expo-font plugin); Android needs one family per weight. */
export const F = {
  r: 'Inter_400Regular',
  m: 'Inter_500Medium',
  sb: 'Inter_600SemiBold',
  b: 'Inter_700Bold',
  xb: 'Inter_800ExtraBold',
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
export const initial = (name?: string | null) => (name || '?').trim().charAt(0).toUpperCase() || '?'

/** Re-render every few seconds so "x min ago" labels stay true. */
export function useTick(ms = 5000) {
  const [, setT] = useState(0)
  useEffect(() => {
    const i = setInterval(() => setT((t) => t + 1), ms)
    return () => clearInterval(i)
  }, [ms])
}

export function Logo({ size = 26, inverted }: { size?: number; inverted?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 28 28">
      <Rect x={5} y={2} width={18} height={24} rx={5} fill={inverted ? C.white : C.red} />
      <Path d="M5 10 L14 16 L23 10" fill="none" stroke={inverted ? C.red : C.bg} strokeWidth={2} />
      <Circle cx={14} cy={16} r={3} fill={C.gold} />
    </Svg>
  )
}

/** "Offline · 2 near": connectivity + radio in one chip. Turns red when the radio needs the user. */
export function StatusChip() {
  const online = useEngine((st) => st.online)
  const peers = useEngine((st) => st.peers.length)
  const transport = useEngine((st) => st.settings.transport)
  const tStatus = useEngine((st) => st.transportStatus)
  const cluster = useEngine((st) => st.settings.cluster)
  const issue = transport === 'nearby' ? radioIssueOf(tStatus) : null
  const dot = issue ? C.red : online ? C.success : C.gold
  const text = issue
    ? issue === 'bluetooth-off'
      ? 'Bluetooth off'
      : issue === 'location-off'
        ? 'Location off'
        : issue === 'unsupported'
          ? 'No radio'
          : 'Allow nearby'
    : `${online ? 'Online' : 'Offline'} · ${peers} near`
  return (
    <Pressable onPress={() => router.push('/mesh')} hitSlop={8} style={s.chipStatus}>
      <View style={{ width: 7, height: 7, borderRadius: 999, backgroundColor: dot }} />
      <Text style={s.chipStatusText}>
        {text}
        {cluster === 'devnet' ? ' · devnet' : ''}
      </Text>
    </Pressable>
  )
}

export function RoundIcon({ icon, onPress, label }: { icon: IconName; onPress: () => void; label: string }) {
  return (
    <Pressable onPress={onPress} accessibilityLabel={label} hitSlop={6} style={({ pressed }) => [s.round, pressed && { backgroundColor: C.surface2 }]}>
      <Icon name={icon} size={20} color={C.text} />
    </Pressable>
  )
}

/** Top bar used by the main screens: logo left, status chip, optional right action. */
export function TopBar({ right }: { right?: React.ReactNode }) {
  return (
    <View style={s.topbar}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Logo />
        <Text style={s.brand}>Red Pocket</Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <StatusChip />
        {right}
      </View>
    </View>
  )
}

/** Plain dark page: SafeArea + padding. `scroll` for long detail screens. */
export function Page({ children, scroll, style }: PropsWithChildren<{ scroll?: boolean; style?: ViewStyle }>) {
  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: C.bg }}>
      {scroll ? (
        <ScrollView contentContainerStyle={[{ padding: 20, paddingBottom: 40, gap: 14 }, style]} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      ) : (
        <View style={[{ flex: 1, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 20 }, style]}>{children}</View>
      )}
    </SafeAreaView>
  )
}

/** Secondary screens (details, settings, history): back button + title, scrolling content. */
export function Screen({ title, subtitle, children, right, back = true }: PropsWithChildren<{ title: string; subtitle?: string; right?: React.ReactNode; back?: boolean }>) {
  return (
    <Page scroll>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 }}>
        {back ? <BackButton /> : null}
        <View style={{ flex: 1 }}>
          <Text style={s.title}>{title}</Text>
          {subtitle ? <Text style={s.subtitle}>{subtitle}</Text> : null}
        </View>
        {right}
      </View>
      {children}
    </Page>
  )
}

export function Pill({ text, color, icon }: { text: string; color: string; icon?: IconName }) {
  return (
    <View style={[s.pill, { backgroundColor: color }]}>
      {icon ? <Icon name={icon} size={13} color="#fff" /> : null}
      <Text style={s.pillText} numberOfLines={1}>
        {text}
      </Text>
    </View>
  )
}

/** Buttons inside a Card sit one step lighter, so a filled-dark secondary button never melts into the card. */
const InCard = createContext(false)

/** Height of the on-screen keyboard (0 when hidden). Edge-to-edge Android does not resize the window for it. */
export function useKeyboardHeight() {
  const [h, setH] = useState(0)
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', (e) => setH(e.endCoordinates.height))
    const hide = Keyboard.addListener('keyboardDidHide', () => setH(0))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [])
  return h
}

export function Card({ children, style, tone }: PropsWithChildren<{ style?: ViewStyle; tone?: 'gold' | 'red' }>) {
  return (
    <View style={[s.card, tone === 'gold' && { borderWidth: 1, borderColor: C.gold }, tone === 'red' && { backgroundColor: C.redDeep }, style]}>
      <InCard.Provider value>{children}</InCard.Provider>
    </View>
  )
}

export function H({ children, style }: PropsWithChildren<{ style?: TextStyle }>) {
  return <Text style={[s.h, style]}>{children}</Text>
}
export function T({ children, style, muted, small, bold }: PropsWithChildren<{ style?: TextStyle; muted?: boolean; small?: boolean; bold?: boolean }>) {
  return <Text style={[s.t, muted && { color: C.muted }, small && { fontSize: 13, lineHeight: 18 }, bold && { fontFamily: F.b }, style]}>{children}</Text>
}
/** The huge centered number. */
export function Big({ children, size = 72, style }: PropsWithChildren<{ size?: number; style?: TextStyle }>) {
  return <Text style={[{ fontFamily: F.xb, fontSize: size, letterSpacing: -size / 24, lineHeight: size * 1.08, color: C.text, textAlign: 'center' }, style]}>{children}</Text>
}

/**
 * The only two button styles: red primary, and filled dark secondary (#1B1416; `onCard` for #241B1D inside cards).
 * Legacy kinds ('gold', 'ghost', 'text') render as secondary.
 */
export function Btn({
  title,
  onPress,
  kind = 'primary',
  icon,
  busy,
  disabled,
  big,
  onCard: onCardProp,
  tint,
  style,
}: {
  title: string
  onPress: () => void
  kind?: 'primary' | 'secondary' | 'gold' | 'ghost' | 'text'
  icon?: IconName
  busy?: boolean
  disabled?: boolean
  big?: boolean
  onCard?: boolean
  /** text/icon colour of a secondary button (e.g. gold for "Get test money") */
  tint?: string
  style?: ViewStyle
}) {
  const inCard = useContext(InCard)
  const onCard = onCardProp ?? inCard
  const primary = kind === 'primary'
  const bg = primary ? C.red : onCard ? C.surface2 : C.surface
  const fg = primary ? C.white : (tint ?? (kind === 'gold' ? C.gold : C.text))
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole="button"
      style={({ pressed }) => [
        s.btn,
        { backgroundColor: pressed ? (primary ? C.redPressed : onCard ? C.line : C.surface2) : bg, opacity: disabled ? 0.4 : 1 },
        big && { minHeight: 60 },
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={fg} /> : icon ? <Icon name={icon} size={20} color={fg} /> : null}
      <Text style={[s.btnText, { color: fg }, big && { fontSize: 17 }]}>{title}</Text>
    </Pressable>
  )
}

/** Back button for pushed screens (top-left, no logo). */
export function BackButton({ onPress }: { onPress?: () => void }) {
  return (
    <Pressable
      onPress={onPress ?? (() => (router.canGoBack() ? router.back() : router.replace('/')))}
      accessibilityLabel="Back"
      hitSlop={6}
      style={({ pressed }) => [s.round, pressed && { backgroundColor: C.surface2 }]}
    >
      <Icon name="back" size={20} color={C.text} />
    </Pressable>
  )
}

/** Round coin badge: brand colour + glyph. */
export function CoinDot({ symbol, size = 40, color, glyph }: { symbol: string; size?: number; color: string; glyph: string }) {
  return (
    <View accessibilityLabel={symbol} style={{ width: size, height: size, borderRadius: 999, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontFamily: F.xb, fontSize: size * 0.4, color: C.bg }}>{glyph}</Text>
    </View>
  )
}

export function Chip({ label, active, onPress, sub, style }: { label: string; active?: boolean; onPress: () => void; sub?: string; style?: ViewStyle }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, active && { backgroundColor: C.text }, style]}>
      <Text style={[s.chipText, active && { color: C.bg }]}>{label}</Text>
      {sub ? <Text style={[s.chipSub, active && { color: C.surface2 }]}>{sub}</Text> : null}
    </Pressable>
  )
}

export function Check({ pass, label, detail }: { pass: boolean; label: string; detail?: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
      <Icon name={pass ? 'check-circle' : 'cancel'} size={18} color={pass ? C.successSoft : C.link} style={{ marginTop: 1 }} />
      <View style={{ flex: 1 }}>
        <T bold small>
          {label}
        </T>
        {detail ? <T small muted>{detail}</T> : null}
      </View>
    </View>
  )
}

/** "Data by CoinGecko API" + snapshot age: required attribution on every screen with prices. */
export function Attribution({ fetchedAt, via }: { fetchedAt?: number | null; via?: string | null }) {
  useTick()
  return (
    <Text style={s.attrText}>
      Data by CoinGecko API{fetchedAt ? ` · ${ago(fetchedAt)}` : ''}
      {via ? ` · via ${via}` : ''}
    </Text>
  )
}

/** Anonymous route for detail screens: one dot per phone (no names, privacy), then Solana. */
export function HopPath({ hops, receipt, pending }: { hops: Pick<Hop, 'online'>[]; receipt?: Receipt; pending?: boolean }) {
  const confirmed = receipt?.status === 'confirmed'
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 5 }}>
      {hops.map((h, i) => (
        <React.Fragment key={i}>
          {i > 0 ? <View style={{ width: 10, height: 2, backgroundColor: C.line }} /> : null}
          <View style={{ width: 10, height: 10, borderRadius: 999, backgroundColor: confirmed ? C.success : C.red }} />
        </React.Fragment>
      ))}
      <View style={{ width: 10, height: 2, backgroundColor: C.line }} />
      <Text style={[s.hopState, { color: confirmed ? C.successSoft : receipt ? C.link : C.muted }]}>
        Solana {confirmed ? `· slot ${receipt?.slot}` : receipt ? '· failed' : pending ? '· waiting' : ''}
      </Text>
    </View>
  )
}

const s = StyleSheet.create({
  topbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  brand: { fontFamily: F.xb, fontSize: 17, letterSpacing: -0.3, color: C.text },
  chipStatus: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.surface, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 999, minHeight: 32 },
  chipStatusText: { fontFamily: F.sb, fontSize: 12, color: C.muted },
  round: { width: 44, height: 44, borderRadius: 999, backgroundColor: C.surface, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: F.xb, fontSize: 24, letterSpacing: -0.5, color: C.text },
  subtitle: { fontFamily: F.r, fontSize: 13, color: C.muted, marginTop: 2 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  pillText: { color: '#fff', fontSize: 11.5, fontFamily: F.b },
  card: { backgroundColor: C.surface, borderRadius: 22, padding: 18, gap: 12 },
  h: { fontFamily: F.b, fontSize: 16, color: C.text },
  t: { fontFamily: F.r, fontSize: 15, color: C.text, lineHeight: 21 },
  btn: { flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center', minHeight: 56, paddingHorizontal: 18, borderRadius: 18 },
  btnText: { fontFamily: F.b, fontSize: 16 },
  chip: { borderRadius: 12, minHeight: 40, paddingHorizontal: 12, justifyContent: 'center', backgroundColor: C.surface, alignItems: 'center' },
  chipText: { fontFamily: F.b, color: C.text, fontSize: 14 },
  chipSub: { fontFamily: F.r, fontSize: 11, color: C.muted, marginTop: 1 },
  attrText: { fontFamily: F.sb, color: C.muted, fontSize: 11.5, textAlign: 'center' },
  hop: { borderWidth: 1.5, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 4, alignItems: 'center' },
  hopName: { fontFamily: F.b, fontSize: 12.5, color: C.text },
  hopState: { fontFamily: F.sb, fontSize: 10.5 },
})
