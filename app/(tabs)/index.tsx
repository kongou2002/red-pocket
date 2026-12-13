// Home: balance in USD (CoinGecko), Give and Receive, the coins in this wallet.
import React from 'react'
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { router } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Icon } from '@/components/icons'
import { C, CoinDot, F, Logo, StatusChip } from '@/components/rp'
import { TAB_SPACE } from '@/components/tabbar'
import { ConnectWalletCard } from '@/components/wallet-connect'
import { refreshOnline, useEngine } from '@/lib/engine'
import { fmtQty, lookOf, useHoldings } from '@/lib/holdings'
import { CLUSTERS } from '@/shared/tokens'

const usd = (v: number) => `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const pct = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)}%`

export default function Home() {
  const h = useHoldings()
  const wallet = useEngine((s) => s.wallet)
  const online = useEngine((s) => s.online)
  const [busy, setBusy] = React.useState(false)
  const pull = async () => {
    setBusy(true)
    await refreshOnline().catch(() => {})
    setBusy(false)
  }
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: TAB_SPACE }}
        refreshControl={<RefreshControl refreshing={busy} onRefresh={pull} tintColor={C.muted} colors={[C.red]} progressBackgroundColor={C.surface} />}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Logo />
            <Text style={{ fontFamily: F.xb, fontSize: 17, letterSpacing: -0.3, color: C.text }}>Red Pocket</Text>
          </View>
          <StatusChip />
        </View>

        <View style={{ gap: 6, paddingTop: 30, paddingBottom: 22 }}>
          <Text style={{ fontFamily: F.sb, fontSize: 14, color: C.muted }}>Balance</Text>
          <Text style={{ fontFamily: F.xb, fontSize: 52, letterSpacing: -2, lineHeight: 56, color: C.text, fontVariant: ['tabular-nums'] }}>{usd(h.total)}</Text>
          <Text style={{ fontFamily: F.b, fontSize: 13, color: h.change == null ? C.muted : h.change > 0 ? C.successSoft : C.link }}>
            {h.change == null || Math.abs(h.change) < 0.05 ? '' : `${pct(h.change)} today `}
            <Text style={{ fontFamily: F.sb, color: '#6E625F' }}>
              {h.change == null || Math.abs(h.change) < 0.05 ? '' : '· '}Prices by CoinGecko · {CLUSTERS[h.cluster].label}
              {!online && h.fetchedAt ? ' · saved' : ''}
            </Text>
          </Text>
        </View>

        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Pressable
            onPress={() => router.push('/give')}
            style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: pressed ? C.redPressed : C.red, borderRadius: 18, padding: 6, paddingRight: 18, minHeight: 60 })}
          >
            <View style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: C.redPressed, alignItems: 'center', justifyContent: 'center' }}>
              <Logo size={22} inverted />
            </View>
            <Text style={{ fontFamily: F.b, fontSize: 17, color: C.white }}>Give</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/receive')}
            style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: pressed ? C.surface2 : C.surface, borderRadius: 18, minHeight: 60 })}
          >
            <Icon name="qr" size={20} color={C.text} />
            <Text style={{ fontFamily: F.b, fontSize: 16, color: C.text }}>Receive</Text>
          </Pressable>
        </View>

        {!wallet ? (
          <View style={{ marginTop: 18 }}>
            <ConnectWalletCard />
          </View>
        ) : (
          <View style={{ marginTop: 18 }}>
            {h.rows.map((r) => {
              const look = lookOf(r.symbol)
              return (
                <Pressable
                  key={r.symbol}
                  onPress={() => router.push({ pathname: '/give', params: { coin: r.symbol } })}
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 62, borderBottomWidth: 1, borderBottomColor: C.surface, opacity: pressed ? 0.7 : 1 })}
                >
                  <CoinDot symbol={r.symbol} color={look.color} glyph={look.glyph} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={{ fontFamily: F.b, fontSize: 15, color: C.text }}>{r.symbol}</Text>
                    <Text style={{ fontFamily: F.sb, fontSize: 12, color: C.muted, fontVariant: ['tabular-nums'] }}>{fmtQty(r.qty, r.symbol)}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 2 }}>
                    <Text style={{ fontFamily: F.b, fontSize: 15, color: C.text, fontVariant: ['tabular-nums'] }}>{usd(r.usd)}</Text>
                    <Text style={{ fontFamily: F.b, fontSize: 12, color: r.change24h == null ? C.muted : r.change24h > 0 ? C.successSoft : r.change24h < 0 ? C.link : C.muted }}>
                      {r.change24h == null ? '·' : pct(r.change24h)}
                    </Text>
                  </View>
                </Pressable>
              )
            })}
            {h.cluster === 'devnet' ? (
              <Text style={{ fontFamily: F.sb, fontSize: 11, color: '#6E625F', marginTop: 12 }}>Devnet test coins, priced at the real coins' CoinGecko price.</Text>
            ) : null}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  )
}
