// Profile: who you are, what you gave and received (settled only), test money on devnet, settings rows.
import React, { useMemo, useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { rpAlert } from '@/components/sheet'
import { router } from 'expo-router'
import * as Clipboard from 'expo-clipboard'
import * as Haptics from 'expo-haptics'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Icon, type IconName } from '@/components/icons'
import { C, F, initial, short } from '@/components/rp'
import { TAB_SPACE } from '@/components/tabbar'
import { useKit } from '@/components/give-form'
import { displayName, useEngine } from '@/lib/engine'
import { useWallet } from '@/lib/signer'
import { giftValue, verifyPacket } from '@/shared/gift'
import { CLUSTERS } from '@/shared/tokens'

function Row({ icon, label, value, valueColor, onPress, first }: { icon: IconName; label: string; value?: string; valueColor?: string; onPress: () => void; first?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, paddingHorizontal: 16, borderTopWidth: first ? 0 : 1, borderTopColor: C.surface2, backgroundColor: pressed ? C.surface2 : 'transparent' })}
    >
      <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: C.surface2, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={18} color={C.text} />
      </View>
      <Text style={{ flex: 1, fontFamily: F.sb, fontSize: 15, color: C.text }}>{label}</Text>
      {value ? <Text style={{ fontFamily: F.sb, fontSize: 13, color: valueColor ?? C.muted }}>{value}</Text> : null}
      <Icon name="chevron" size={16} color={C.muted} />
    </Pressable>
  )
}

export default function Profile() {
  const w = useWallet()
  const kit = useKit()
  const name = useEngine((s) => displayName(s))
  const cluster = useEngine((s) => s.settings.cluster)
  const packets = useEngine((s) => s.packets)
  const online = useEngine((s) => s.online)
  const [copied, setCopied] = useState(false)
  const totals = useMemo(() => {
    let given = 0
    let received = 0
    for (const r of Object.values(packets)) {
      if (r.receipt?.status !== 'confirmed') continue // settled (verified) only
      try {
        const v = verifyPacket(r.packet)
        const g = v.snapshot ? giftValue(v.gift, v.snapshot) : null
        if (!g) continue
        if (r.role === 'giver') given += g.usd
        if (r.role === 'receiver') received += g.usd
      } catch {}
    }
    return { given, received }
  }, [packets])

  const copy = async () => {
    if (!w.address) return
    await Clipboard.setStringAsync(w.address)
    Haptics.selectionAsync().catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  const backup = () => {
    if (w.kind === 'local') return router.push('/backup')
    rpAlert('Back up wallet', 'Your keys live in your wallet app (Seed Vault, Phantom or Solflare). Back up the recovery phrase there. Red Pocket never sees it.')
  }
  const testMoney = async () => {
    if (await kit.run('fund')) rpAlert('Test money sent', 'Devnet SOL, test USDC, BONK and WIF are on the way to your wallet.')
  }

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: TAB_SPACE }}>
        <View style={{ alignItems: 'center', gap: 10, paddingTop: 34, paddingBottom: 26 }}>
          <View style={{ width: 84, height: 84, borderRadius: 999, backgroundColor: C.gold, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontFamily: F.xb, fontSize: 34, color: C.bg }}>{initial(name)}</Text>
          </View>
          <Text style={{ fontFamily: F.xb, fontSize: 22, color: C.text }}>{name}</Text>
          {w.address ? (
            <Pressable onPress={copy} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36, paddingHorizontal: 14, borderRadius: 999, backgroundColor: C.surface }}>
              <Text style={{ fontFamily: F.sb, fontSize: 13, color: C.muted }}>{copied ? 'Copied' : short(w.address, 4)}</Text>
              <Icon name={copied ? 'check' : 'copy'} size={16} color={C.muted} />
            </Pressable>
          ) : null}
        </View>

        <View style={{ flexDirection: 'row', gap: 10, marginBottom: 16 }}>
          <View style={{ flex: 1, backgroundColor: C.surface, borderRadius: 18, paddingVertical: 14, paddingHorizontal: 16, gap: 4 }}>
            <Text style={{ fontFamily: F.sb, fontSize: 12, color: C.muted }}>Given</Text>
            <Text style={{ fontFamily: F.xb, fontSize: 20, color: C.text }}>${totals.given.toFixed(2)}</Text>
          </View>
          <View style={{ flex: 1, backgroundColor: C.surface, borderRadius: 18, paddingVertical: 14, paddingHorizontal: 16, gap: 4 }}>
            <Text style={{ fontFamily: F.sb, fontSize: 12, color: C.muted }}>Received</Text>
            <Text style={{ fontFamily: F.xb, fontSize: 20, color: C.successSoft }}>${totals.received.toFixed(2)}</Text>
          </View>
        </View>

        {CLUSTERS[cluster].testFaucet ? (
          <View style={{ marginBottom: 16, gap: 6 }}>
            <Pressable
              disabled={!online || !!kit.busy}
              onPress={testMoney}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 56, borderRadius: 18, backgroundColor: pressed ? C.surface2 : C.surface, opacity: online ? 1 : 0.5 })}
            >
              <Icon name="hand-coins" size={20} color={C.gold} />
              <Text style={{ fontFamily: F.b, fontSize: 16, color: C.gold }}>{kit.busy === 'fund' ? 'Sending test money…' : online ? 'Get test money' : 'Get test money (needs internet)'}</Text>
            </Pressable>
            {kit.err ? <Text style={{ fontFamily: F.sb, fontSize: 12, color: C.link, textAlign: 'center' }}>{kit.err}</Text> : null}
          </View>
        ) : null}

        <View style={{ backgroundColor: C.surface, borderRadius: 20, overflow: 'hidden' }}>
          <Row first icon="wallet" label="Wallet" value={w.kind === 'local' ? 'In-app wallet' : w.kind === 'mwa' ? 'Mobile wallet' : 'Not connected'} valueColor={w.kind ? C.successSoft : C.gold} onPress={() => router.push('/settings')} />
          <Row icon="globe" label="Network" value={CLUSTERS[cluster].label} onPress={() => router.push('/settings')} />
          <Row icon="shield" label="Back up wallet" value={w.kind === 'local' ? 'In-app key' : ''} onPress={backup} />
          <Row icon="chart" label="Prices" value="CoinGecko" onPress={() => router.push('/give-details')} />
          <Row icon="hub" label="Nearby & relay" onPress={() => router.push('/mesh')} />
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}
