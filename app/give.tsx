// Give (pushed from Home): one person or a lucky pocket, a huge amount, the coin, a keypad, "Hold phones to give".
import { Icon, type IconName } from '@/components/icons'
import { OFFLINE_CAP_USD } from '@/shared/gift'
import React, { useEffect } from 'react'
import { Pressable, Text, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { useGiftDraft, useKit } from '@/components/give-form'
import { BackButton, Big, C, Chip, CoinDot, F, Page, StatusChip } from '@/components/rp'
import { fmtQty, lookOf } from '@/lib/holdings'
import { GIFT_TOKENS } from '@/shared/tokens'
import { useConnect } from '@/components/wallet-connect'
import { pressKey, setDraft } from '@/lib/draft'

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', 'del']
const PRESETS = [5, 10, 20, 50]

export default function GiveScreen() {
  const draft = useGiftDraft()
  const kit = useKit()
  const c = useConnect()
  const usd = draft.usd
  const other = draft.options.find((o: any) => o.entry.symbol !== draft.symbol && o.enough && o.check.ok)
  const units = draft.chosen ? `≈ ${fmtQty(draft.chosen.amount, draft.symbol)}` : `≈ - ${draft.symbol}`
  const { coin } = useLocalSearchParams<{ coin?: string }>()
  useEffect(() => {
    if (coin && GIFT_TOKENS.some((t) => t.symbol === coin)) setDraft({ symbol: coin })
  }, [coin])

  // The one thing in the way, if any, shown as a single short line above the button.
  const blocker = !c.account
    ? { text: 'Connect a wallet to give', fix: c.run }
    : !kit.ready
      ? { text: kit.busy === 'kit' ? 'Preparing envelopes…' : 'No offline envelopes yet · Prepare', fix: () => kit.run('kit') }
      : !draft.passport
        ? { text: 'Waiting for prices (needs internet once)', fix: undefined }
        : usd <= 0
          ? { text: 'Enter an amount', fix: undefined }
          : usd > OFFLINE_CAP_USD
            ? { text: `Offline gifts are up to $${OFFLINE_CAP_USD} each`, fix: undefined }
          : draft.chosen && !draft.chosen.enough
            ? other?.enough && other.check.ok
              ? { text: `Not enough ${draft.symbol} · Use ${other.entry.symbol}`, fix: () => setDraft({ symbol: other.entry.symbol }) }
              : { text: `Not enough ${draft.symbol}`, fix: () => router.push('/give-details') }
            : draft.chosen && !draft.chosen.check.ok
              ? { text: 'Too big to sell safely · Details', fix: () => router.push('/give-details') }
              : null

  const meme = ['SOL', 'USDC'].includes(draft.symbol) ? 'BONK' : draft.symbol
  const pills = ['SOL', 'USDC', meme]
  return (
    <Page style={{ paddingBottom: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }}>
        <BackButton />
        <StatusChip />
      </View>
      <View style={{ flexDirection: 'row', backgroundColor: C.surface, borderRadius: 14, padding: 4, marginTop: 10 }}>
        <View style={{ flex: 1, minHeight: 36, borderRadius: 10, backgroundColor: C.text, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: F.b, fontSize: 14, color: C.bg }}>One person</Text>
        </View>
        <Pressable onPress={() => router.replace('/lucky')} style={{ flex: 1, minHeight: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: F.b, fontSize: 14, color: C.muted }}>Lucky pocket</Text>
        </Pressable>
      </View>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
        <Big>{`$${draft.usd || 0}`}</Big>
        <Text style={{ fontFamily: F.sb, fontSize: 14, color: C.muted, fontVariant: ['tabular-nums'] }}>{units}</Text>
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 8 }}>
          {pills.map((sym) => {
            const on = sym === draft.symbol
            const look = lookOf(sym)
            return (
              <Pressable key={sym} onPress={() => setDraft({ symbol: sym })} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 34, paddingLeft: 6, paddingRight: 11, borderRadius: 999, backgroundColor: on ? C.text : C.surface }}>
                <CoinDot symbol={sym} size={18} color={look.color} glyph={look.glyph} />
                <Text style={{ fontFamily: F.b, fontSize: 13, color: on ? C.bg : C.text }}>{sym}</Text>
              </Pressable>
            )
          })}
          <Pressable onPress={() => router.navigate('/coins')} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 34, paddingHorizontal: 11, borderRadius: 999, backgroundColor: C.surface }}>
            <Icon name="fire" size={15} weight="fill" color={C.gold} />
            <Text style={{ fontFamily: F.b, fontSize: 13, color: C.gold }}>More</Text>
          </Pressable>
        </View>
        <Pressable onPress={() => router.push('/give-details')} hitSlop={8} style={{ minHeight: 28, justifyContent: 'center' }}>
          <Text style={{ fontFamily: F.sb, fontSize: 11, color: '#6E625F' }}>Price by CoinGecko · locked when you give</Text>
        </Pressable>
      </View>

      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
        {PRESETS.map((v) => (
          <Chip key={v} label={`$${v}`} active={String(v) === String(draft.usd)} onPress={() => setDraft({ digits: String(v) })} style={{ flex: 1 }} />
        ))}
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 12 }}>
        {KEYS.map((k) => (
          <Pressable
            key={k}
            accessibilityLabel={k === 'del' ? 'Delete' : k}
            onPress={() => {
              Haptics.selectionAsync().catch(() => {})
              pressKey(k)
            }}
            style={({ pressed }) => ({ width: '33.33%', height: 54, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: pressed ? C.surface : 'transparent' })}
          >
            {k === 'del' ? (
              <Icon name="backspace" size={22} color={C.text} />
            ) : (
              <Text style={{ fontFamily: F.m, fontSize: 26, color: C.text }}>{k}</Text>
            )}
          </Pressable>
        ))}
      </View>

      {/* Fixed height so the keypad never jumps when the hint comes and goes. */}
      <Pressable onPress={blocker?.fix} disabled={!blocker?.fix} style={{ height: 34, justifyContent: 'center', marginBottom: 4 }}>
        <Text style={{ fontFamily: F.sb, fontSize: 13, color: C.gold, textAlign: 'center' }}>{blocker?.text ?? ''}</Text>
      </Pressable>
      {kit.err ? <Text style={{ fontFamily: F.sb, fontSize: 12.5, color: C.link, textAlign: 'center', marginBottom: 6 }}>{kit.err}</Text> : null}

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Pressable
          disabled={!!blocker}
          onPress={() => router.push('/nearby')}
          style={({ pressed }) => ({
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            backgroundColor: pressed ? C.redPressed : C.red,
            borderRadius: 18,
            padding: 6,
            paddingRight: 18,
            minHeight: 60,
            opacity: blocker ? 0.45 : 1,
          })}
        >
          <View style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: C.redPressed, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="keyboard-double-arrow-right" size={26} color={C.white} />
          </View>
          <Text style={{ fontFamily: F.b, fontSize: 17, color: C.white }}>Hold phones to give</Text>
        </Pressable>
        <Pressable
          accessibilityLabel="Scan a receive code"
          onPress={() => router.push('/scan')}
          style={({ pressed }) => ({ width: 60, height: 60, borderRadius: 18, backgroundColor: pressed ? C.surface2 : C.surface, alignItems: 'center', justifyContent: 'center' })}
        >
          <Icon name="qr" size={24} color={C.text} />
        </Pressable>
      </View>
    </Page>
  )
}
