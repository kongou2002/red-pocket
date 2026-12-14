// Lucky pocket (7): a total, a coin, how many people, lucky or equal split. Starting it needs internet once (one
// wallet signature funds an ephemeral pocket key); after that phones nearby open shares with no internet and no
// wallet prompt on the host's phone.
import React, { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { Icon } from '@/components/icons'
import { BackButton, C, CoinDot, F, Page, StatusChip } from '@/components/rp'
import { useDraftState } from '@/lib/draft'
import { useKit } from '@/components/give-form'
import { finishPocket, myNoncesReady, preparePocket, useEngine } from '@/lib/engine'
import { fmtQty, lookOf } from '@/lib/holdings'
import { useWallet } from '@/lib/signer'
import { friendlyError } from '@/lib/wallet'
import { pocketSummary } from '@/shared/approval'
import { POCKET_MAX_PEOPLE, type Split } from '@/shared/pocket'

const PRESETS = [10, 20, 50, 88]
const COINS = ['SOL', 'USDC', 'BONK', 'WIF']

export default function Lucky() {
  const d = useDraftState()
  const w = useWallet()
  const passport = useEngine((s) => s.passport)
  const online = useEngine((s) => s.online)
  const ready = useEngine(() => myNoncesReady())
  const [total, setTotal] = useState(20)
  const [symbol, setSymbol] = useState(COINS.includes(d.symbol) ? d.symbol : 'BONK')
  const [people, setPeople] = useState(3)
  const [split, setSplit] = useState<Split>('lucky')
  const [busy, setBusy] = useState(false)
  const kit = useKit()
  const need = Math.max(0, people - ready)
  const [err, setErr] = useState<string | null>(null)
  const entry = passport ? JSON.parse(passport.signed.body).tokens.find((t: any) => t.symbol === symbol) : null
  const qty = entry?.priceUsd ? total / entry.priceUsd : 0
  const meme = !['SOL', 'USDC'].includes(symbol)

  const start = async () => {
    setErr(null)
    if (need > 0) {
      await kit.run('kit', need + 1) // one spare for an ordinary gift
      return
    }
    setBusy(true)
    try {
      const plan = await preparePocket({ usd: total, symbol, n: people, split })
      const [signed] = await w.signTransactions([plan.tx], pocketSummary({ usd: total, symbol, qty, n: people, split, pocket: plan.pocket.id }))
      const id = await finishPocket(signed, plan)
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
      router.replace(`/host/${id}`)
    } catch (e) {
      setErr(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }

  const chip = (on: boolean) => ({ flex: 1, minHeight: 40, borderRadius: 12, alignItems: 'center' as const, justifyContent: 'center' as const, backgroundColor: on ? C.text : C.surface })
  return (
    <Page style={{ paddingBottom: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }}>
        <BackButton />
        <StatusChip />
      </View>
      <View style={{ flexDirection: 'row', backgroundColor: C.surface, borderRadius: 14, padding: 4, marginTop: 10 }}>
        <Pressable onPress={() => router.replace('/give')} style={{ flex: 1, minHeight: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: F.b, fontSize: 14, color: C.muted }}>One person</Text>
        </Pressable>
        <View style={{ flex: 1, minHeight: 36, borderRadius: 10, backgroundColor: C.text, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: F.b, fontSize: 14, color: C.bg }}>Lucky pocket</Text>
        </View>
      </View>

      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
        <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: F.xb, fontSize: 60, letterSpacing: -2.5, color: C.text }}>
          {meme ? fmtQty(qty) : `$${total}`}
          {meme ? <Text style={{ fontSize: 22, letterSpacing: -0.4 }}> {symbol}</Text> : null}
        </Text>
        <Text style={{ fontFamily: F.b, fontSize: 16, color: C.muted, fontVariant: ['tabular-nums'] }}>{meme ? `≈ $${total}` : `≈ ${fmtQty(qty, symbol)}`}</Text>
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 4 }}>
          {COINS.map((sym) => {
            const on = sym === symbol
            const look = lookOf(sym)
            return (
              <Pressable key={sym} onPress={() => setSymbol(sym)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 34, paddingLeft: 6, paddingRight: 11, borderRadius: 999, backgroundColor: on ? C.text : C.surface }}>
                <CoinDot symbol={sym} size={18} color={look.color} glyph={look.glyph} />
                <Text style={{ fontFamily: F.b, fontSize: 13, color: on ? C.bg : C.text }}>{sym}</Text>
              </Pressable>
            )
          })}
        </View>
      </View>

      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
        {PRESETS.map((v) => (
          <Pressable key={v} onPress={() => setTotal(v)} style={chip(v === total)}>
            <Text style={{ fontFamily: F.b, fontSize: 14, color: v === total ? C.bg : C.text }}>${v}</Text>
          </Pressable>
        ))}
      </View>

      <View style={{ backgroundColor: C.surface, borderRadius: 20, paddingVertical: 6, paddingHorizontal: 16, marginBottom: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 60, borderBottomWidth: 1, borderBottomColor: C.surface2 }}>
          <View>
            <Text style={{ fontFamily: F.b, fontSize: 15, color: C.text }}>People</Text>
            <Text style={{ fontFamily: F.sb, fontSize: 12, color: C.muted }}>{ready} offline envelopes ready</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Pressable accessibilityLabel="Fewer people" onPress={() => setPeople(Math.max(2, people - 1))} style={{ width: 44, height: 44, borderRadius: 999, backgroundColor: C.surface2, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="minus" size={20} color={C.text} />
            </Pressable>
            <Text style={{ width: 40, textAlign: 'center', fontFamily: F.xb, fontSize: 20, color: C.text }}>{people}</Text>
            <Pressable accessibilityLabel="More people" onPress={() => setPeople(Math.min(POCKET_MAX_PEOPLE, people + 1))} style={{ width: 44, height: 44, borderRadius: 999, backgroundColor: C.surface2, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="plus" size={20} color={C.text} />
            </Pressable>
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 60 }}>
          <View style={{ gap: 2 }}>
            <Text style={{ fontFamily: F.b, fontSize: 15, color: C.text }}>Split</Text>
            <Text style={{ fontFamily: F.sb, fontSize: 12, color: C.muted }}>{split === 'lucky' ? 'Random amounts · shake to see' : `$${(total / people).toFixed(2)} each`}</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {(['lucky', 'equal'] as Split[]).map((m) => (
              <Pressable key={m} onPress={() => setSplit(m)} style={{ minHeight: 36, paddingHorizontal: 14, borderRadius: 9, justifyContent: 'center', backgroundColor: split === m ? C.red : C.surface2 }}>
                <Text style={{ fontFamily: F.b, fontSize: 13, color: split === m ? C.white : C.text }}>{m === 'lucky' ? 'Lucky' : 'Equal'}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      </View>

      <Text style={{ fontFamily: F.sb, fontSize: 12, color: err ? C.link : C.gold, textAlign: 'center', minHeight: 32 }}>
        {err ?? kit.err ?? (!online ? 'Starting a pocket needs internet once' : need > 0 ? `Each person needs an offline envelope · ${ready} of ${people} ready` : '')}
      </Text>
      <Pressable
        disabled={busy || !!kit.busy || !online}
        onPress={start}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: pressed ? C.redPressed : C.red, borderRadius: 18, padding: 6, paddingRight: 18, minHeight: 60, opacity: busy || !!kit.busy || !online ? 0.5 : 1 })}
      >
        <View style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: C.redPressed, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="keyboard-double-arrow-right" size={26} color={C.white} />
        </View>
        <Text style={{ fontFamily: F.b, fontSize: 17, color: C.white }}>{busy ? 'Starting the pocket…' : kit.busy ? 'Preparing envelopes…' : need > 0 ? `Prepare ${Math.min(5, need + 1)} offline envelopes` : 'Hold phones to share'}</Text>
      </Pressable>
    </Page>
  )
}
