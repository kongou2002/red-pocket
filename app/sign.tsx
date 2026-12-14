// The in-app wallet's approval screen: shown every time Red Pocket's own wallet is asked to sign. Headline from the
// caller, fee payer and programs decoded from the transaction. Holding the red button signs; Cancel (or back) rejects.
import React, { useEffect, useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { router } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Icon } from '@/components/icons'
import { HoldButton } from '@/components/hold-button'
import { Btn, C, F } from '@/components/rp'
import { approve, expireApproval, settleApproval, usePendingApproval } from '@/lib/approval'
import { approvalRows, approvalTtlMs, detailRows, mergeDetails, networkLabel, type SummaryRow } from '@/shared/approval'

function Rows({ rows }: { rows: SummaryRow[] }) {
  return (
    <View style={{ backgroundColor: C.surface, borderRadius: 22, paddingHorizontal: 18 }}>
      {rows.map((r, i) => (
        <View key={r.label} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 16, paddingVertical: 13, borderTopWidth: i ? 1 : 0, borderTopColor: C.surface2 }}>
          <Text style={{ fontFamily: F.sb, fontSize: 13.5, color: C.muted, paddingTop: 1 }}>{r.label}</Text>
          <View style={{ flex: 1, alignItems: 'flex-end', gap: 2 }}>
            <Text style={{ fontFamily: F.b, fontSize: 14.5, color: C.text, textAlign: 'right' }}>{r.value}</Text>
            {r.sub ? <Text style={{ fontFamily: F.sb, fontSize: 12, color: C.muted, textAlign: 'right' }}>{r.sub}</Text> : null}
          </View>
        </View>
      ))}
    </View>
  )
}

export default function Sign() {
  const a = usePendingApproval()
  const [open, setOpen] = useState(false)
  useEffect(() => () => settleApproval(), [])
  useEffect(() => {
    if (!a) {
      if (router.canGoBack()) router.back()
      else router.replace('/')
    }
  }, [a])
  const ttl = a ? approvalTtlMs(mergeDetails(a.details)) : null
  const startedAt = a?.startedAt ?? 0
  const [left, setLeft] = useState<number | null>(null)
  useEffect(() => {
    if (ttl == null) return
    const tick = () => {
      const rest = Math.ceil((startedAt + ttl - Date.now()) / 1000)
      setLeft(rest)
      if (rest <= 0) {
        expireApproval()
        router.back()
      }
    }
    tick()
    const i = setInterval(tick, 1000)
    return () => clearInterval(i)
  }, [ttl, startedAt])
  if (!a) return <View style={{ flex: 1, backgroundColor: C.bg }} />
  const { summary, ctx } = a
  const d = mergeDetails(a.details)
  const done = () => {
    approve()
    router.back()
  }
  const cancel = () => router.back()
  const offlineNote = summary.kind === 'give' || summary.kind === 'chipin'
  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, paddingHorizontal: 20, paddingTop: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: C.surface, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="shield" size={20} color={C.gold} />
          </View>
          <Text style={{ fontFamily: F.xb, fontSize: 17, letterSpacing: -0.3, color: C.text }}>Red Pocket Wallet</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.surface, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 999, minHeight: 32 }}>
          <View style={{ width: 7, height: 7, borderRadius: 999, backgroundColor: ctx.cluster === 'devnet' ? C.gold : C.success }} />
          <Text style={{ fontFamily: F.sb, fontSize: 12, color: C.muted }}>{networkLabel(ctx.cluster)}</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 20, paddingBottom: 12 }} showsVerticalScrollIndicator={false}>
        <View style={{ alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 26, flexGrow: 1 }}>
          <Text style={{ fontFamily: F.sb, fontSize: 14, color: C.muted }}>{summary.action}</Text>
          <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: F.xb, fontSize: 64, letterSpacing: -2.6, lineHeight: 70, color: C.text, textAlign: 'center' }}>
            {summary.hero}
          </Text>
          {summary.heroSub ? <Text style={{ fontFamily: F.sb, fontSize: 14, color: C.muted, fontVariant: ['tabular-nums'], textAlign: 'center' }}>{summary.heroSub}</Text> : null}
        </View>

        <Rows rows={approvalRows(summary, d, ctx)} />

        {summary.note ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 6, paddingTop: 14 }}>
            <Icon name={offlineNote ? 'offline' : 'shield'} size={16} color={C.gold} />
            <Text style={{ flex: 1, fontFamily: F.sb, fontSize: 12.5, color: C.muted }}>{summary.note}</Text>
          </View>
        ) : null}

        <View style={{ marginTop: 12, gap: 8 }}>
          <Pressable accessibilityRole="button" onPress={() => setOpen(!open)} hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 6 }}>
            <Text style={{ fontFamily: F.b, fontSize: 13.5, color: C.muted }}>{open ? 'Hide details' : 'Details'}</Text>
            <View style={{ transform: [{ rotate: open ? '-90deg' : '90deg' }] }}>
              <Icon name="chevron" size={14} color={C.muted} />
            </View>
          </Pressable>
          {open ? <Rows rows={detailRows(d, ctx)} /> : null}
        </View>
      </ScrollView>

      <View style={{ paddingHorizontal: 20, paddingTop: 8, gap: 10 }}>
        {left != null && left <= 15 ? <Text style={{ fontFamily: F.sb, fontSize: 12.5, color: C.gold, textAlign: 'center' }}>Network window closes in {Math.max(0, left)} s</Text> : null}
        <HoldButton label="Hold to sign" onComplete={done} />
        <Btn title="Cancel" kind="secondary" onPress={cancel} />
      </View>
    </SafeAreaView>
  )
}
