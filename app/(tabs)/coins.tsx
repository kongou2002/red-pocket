// Coins (Search tab): CoinGecko's Solana meme coins (Trending / Top gainers) and what this wallet holds.
// Offline: only the coins in the wallet (priced by the saved signed snapshot). Tapping a giftable coin opens Give.
import React, { useEffect, useMemo, useState } from 'react'
import { Image, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { rpAlert } from '@/components/sheet'
import { router } from 'expo-router'
import * as Clipboard from 'expo-clipboard'
import { SafeAreaView } from 'react-native-safe-area-context'
import Svg, { Path } from 'react-native-svg'
import { BlurView } from 'expo-blur'
import { Icon } from '@/components/icons'
import { C, CoinDot, F, useKeyboardHeight } from '@/components/rp'
import { TAB_SPACE } from '@/components/tabbar'
import { useEngine } from '@/lib/engine'
import { fmtPrice, fmtQty, lookOf, useHoldings } from '@/lib/holdings'
import { GIFT_TOKENS } from '@/shared/tokens'

type Coin = { id: string; symbol: string; name: string; image?: string; priceUsd: number; change24h: number | null; spark?: number[] }
type Market = { fetchedAt: number; trending: Coin[]; topGainers: Coin[] }
type Tab = 'Trending' | 'In wallet' | 'Top gainers'

const GIFTABLE = new Map(GIFT_TOKENS.map((t) => [t.coingeckoId, t.symbol]))
let cache: Market | null = null

function useMarket(online: boolean, api: string) {
  const [m, setM] = useState<Market | null>(cache)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (!online) return
    let dead = false
    fetch(`${api}/api/coins`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((j: Market) => {
        cache = j
        if (!dead) setM(j)
      })
      .catch((e) => !dead && setErr(String(e?.message ?? e)))
    return () => {
      dead = true
    }
  }, [online, api])
  return { market: m, err }
}

function Spark({ data, up }: { data?: number[]; up: boolean }) {
  if (!data || data.length < 2) return <View style={{ width: 56 }} />
  const step = Math.max(1, Math.floor(data.length / 24))
  const pts = data.filter((_, i) => i % step === 0)
  const lo = Math.min(...pts)
  const hi = Math.max(...pts)
  const d = pts.map((v, i) => `${i ? 'L' : 'M'}${((i / (pts.length - 1)) * 54 + 1).toFixed(1)} ${(21 - ((v - lo) / (hi - lo || 1)) * 18).toFixed(1)}`).join(' ')
  return (
    <Svg width={56} height={24} viewBox="0 0 56 24">
      <Path d={d} fill="none" stroke={up ? C.success : C.red} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  )
}

export default function Coins() {
  const online = useEngine((s) => s.online)
  const api = useEngine((s) => s.settings.proxyUrl)
  const cluster = useEngine((s) => s.settings.cluster)
  const holdings = useHoldings()
  const { market, err } = useMarket(online, api)
  const [tab, setTab] = useState<Tab>('Trending')
  const [q, setQ] = useState('')
  const kb = useKeyboardHeight()
  const shownTab: Tab = online ? tab : 'In wallet'
  const held = new Map(holdings.rows.map((r) => [r.symbol, r]))

  const rows = useMemo(() => {
    const wallet: Coin[] = holdings.rows
      .filter((r) => r.qty > 0 || !online)
      .map((r) => ({ id: GIFT_TOKENS.find((t) => t.symbol === r.symbol)!.coingeckoId, symbol: r.symbol, name: r.name, priceUsd: r.priceUsd, change24h: r.change24h }))
    const list = shownTab === 'In wallet' ? wallet : shownTab === 'Trending' ? (market?.trending ?? []) : (market?.topGainers ?? [])
    const needle = q.trim().toLowerCase()
    return needle ? list.filter((c) => c.symbol.toLowerCase().includes(needle) || c.name.toLowerCase().includes(needle) || c.id === needle) : list
  }, [holdings.rows, market, shownTab, q, online])

  const pick = (c: Coin) => {
    const sym = GIFTABLE.get(c.id) ?? (GIFT_TOKENS.some((t) => t.symbol === c.symbol.toUpperCase()) ? c.symbol.toUpperCase() : null)
    if (sym) return router.push({ pathname: '/give', params: { coin: sym } })
    rpAlert(
      c.symbol.toUpperCase(),
      cluster === 'devnet'
        ? 'Swaps run on Solana mainnet (through Jupiter). This build is on devnet, so you can give SOL, USDC and the test BONK and WIF coins.'
        : 'Swapping from SOL is not in this build yet. You can give SOL, USDC, BONK and WIF.',
    )
  }

  const tabs: Tab[] = online ? ['Trending', 'In wallet', 'Top gainers'] : ['In wallet']
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={{ paddingHorizontal: 20, paddingTop: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }}>
          <Text style={{ fontFamily: F.xb, fontSize: 22, letterSpacing: -0.4, color: C.text }}>Coins</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32, paddingHorizontal: 10, borderRadius: 999, backgroundColor: C.surface }}>
            <View style={{ width: 7, height: 7, borderRadius: 999, backgroundColor: online ? C.success : C.gold }} />
            <Text style={{ fontFamily: F.sb, fontSize: 12, color: C.muted }}>{online ? 'Online' : 'Offline'}</Text>
          </View>
        </View>
        <Text style={{ fontFamily: F.sb, fontSize: 11, color: '#6E625F', marginTop: 6 }}>Prices by CoinGecko · tap a coin to give it</Text>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
          {tabs.map((l) => {
            const on = l === shownTab
            return (
              <Pressable key={l} onPress={() => setTab(l)} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 36, paddingHorizontal: 14, borderRadius: 999, backgroundColor: on ? C.text : C.surface }}>
                {l === 'Trending' ? <Icon name="fire" size={15} weight="fill" color={C.gold} /> : null}
                <Text style={{ fontFamily: F.b, fontSize: 13, color: on ? C.bg : C.muted }}>{l}</Text>
              </Pressable>
            )
          })}
        </View>
        {!online ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12, padding: 10, paddingHorizontal: 12, borderRadius: 12, backgroundColor: 'rgba(242,193,78,0.10)' }}>
            <View style={{ width: 7, height: 7, borderRadius: 999, backgroundColor: C.gold }} />
            <Text style={{ fontFamily: F.sb, fontSize: 12, color: C.gold }}>Offline · showing coins in your wallet</Text>
          </View>
        ) : null}
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: TAB_SPACE + 64 }} keyboardShouldPersistTaps="handled">
        {online && !market && shownTab !== 'In wallet' ? (
          <Text style={{ fontFamily: F.sb, fontSize: 13, color: C.muted, marginTop: 20 }}>{err ? `Could not load coins (${err})` : 'Loading CoinGecko…'}</Text>
        ) : null}
        {rows.map((c, i) => {
          const sym = c.symbol.toUpperCase()
          const giftSym = GIFTABLE.get(c.id) ?? (held.has(sym) ? sym : null)
          const h = giftSym ? held.get(giftSym) : null
          const up = (c.change24h ?? 0) >= 0
          const look = lookOf(sym)
          const sub = h && h.qty > 0 ? `You have ${fmtQty(h.qty)}` : giftSym ? (cluster === 'devnet' ? 'Devnet test coin' : 'Give it') : cluster === 'devnet' ? 'Mainnet swap only' : 'Swap from SOL'
          return (
            <Pressable
              key={`${c.id}-${i}`}
              onPress={() => pick(c)}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, borderBottomWidth: 1, borderBottomColor: C.surface, opacity: pressed ? 0.7 : 1 })}
            >
              <Text style={{ width: 18, fontFamily: F.b, fontSize: 12, color: '#6E625F', fontVariant: ['tabular-nums'] }}>{i + 1}</Text>
              {c.image ? <Image source={{ uri: c.image }} style={{ width: 38, height: 38, borderRadius: 999, backgroundColor: C.surface }} /> : <CoinDot symbol={sym} size={38} color={look.color} glyph={look.glyph} />}
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text style={{ fontFamily: F.b, fontSize: 15, color: C.text }}>{sym}</Text>
                <Text numberOfLines={1} style={{ fontFamily: F.sb, fontSize: 12, color: h && h.qty > 0 ? C.gold : C.muted }}>
                  {sub}
                </Text>
              </View>
              <Spark data={c.spark} up={up} />
              <View style={{ width: 86, alignItems: 'flex-end', gap: 2 }}>
                <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: F.b, fontSize: 14, color: C.text, fontVariant: ['tabular-nums'] }}>
                  {fmtPrice(c.priceUsd)}
                </Text>
                <Text style={{ fontFamily: F.b, fontSize: 12, color: c.change24h == null ? C.muted : up ? C.successSoft : C.link }}>
                  {c.change24h == null ? '·' : `${up ? '+' : ''}${c.change24h.toFixed(1)}%`}
                </Text>
              </View>
            </Pressable>
          )
        })}
      </ScrollView>

      <View style={{ position: 'absolute', left: 30, right: 30, bottom: kb ? kb + 40 : 24 + 60 + 14, height: 46, borderRadius: 999, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' }}>
        <BlurView intensity={40} tint="dark" experimentalBlurMethod="dimezisBlurView" style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 16, paddingRight: 8, backgroundColor: 'rgba(36,27,29,0.6)' }}>
          <Icon name="search" size={18} color={C.muted} />
          <TextInput value={q} onChangeText={setQ} placeholder="Search coins" placeholderTextColor={C.muted} style={{ flex: 1, fontFamily: F.m, fontSize: 14, color: C.text, paddingVertical: 0 }} autoCorrect={false} autoCapitalize="none" />
          <Pressable
            onPress={async () => setQ(((await Clipboard.getStringAsync()) || '').trim().slice(0, 64))}
            style={{ minHeight: 30, paddingHorizontal: 12, borderRadius: 999, backgroundColor: C.surface2, justifyContent: 'center' }}
          >
            <Text style={{ fontFamily: F.b, fontSize: 12, color: C.text }}>Paste</Text>
          </Pressable>
        </BlurView>
      </View>
    </SafeAreaView>
  )
}
