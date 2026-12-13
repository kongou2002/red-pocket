// Hold phones together: waves from the centre, nearby phones pop in, tap one to sign and drop. No internet needed.
import { Icon, type IconName } from '@/components/icons'
import React, { useEffect, useState } from 'react'
import { Pressable, Text, View, useWindowDimensions } from 'react-native'
import { router } from 'expo-router'
import { PeerBubble, Radar } from '@/components/art'
import { useGiftDraft, useSignAndHand } from '@/components/give-form'
import { Btn, C, F, Logo, Page, RoundIcon, initial } from '@/components/rp'
import { cancelOffers, getState, restartTransport, sendOffer, useEngine } from '@/lib/engine'
import { fingerprint } from '@/shared/peers'
import { fixRadioIssue, radioIssueOf } from '@/lib/transport-nearby'
import { friendlyError } from '@/lib/wallet'

// Discovery order decides the slot (angle, ring). No fake distances: we have no RSSI.
const SLOTS = [
  { a: -55, r: 0.36 },
  { a: 150, r: 0.4 },
  { a: 35, r: 0.42 },
  { a: -140, r: 0.38 },
  { a: 95, r: 0.3 },
  { a: -95, r: 0.44 },
]

const ISSUE_TEXT: Record<string, { title: string; action: string }> = {
  'bluetooth-off': { title: 'Turn on Bluetooth', action: 'Turn on' },
  'location-off': { title: 'Turn on Location', action: 'Open settings' },
  permission: { title: 'Allow nearby devices', action: 'Allow' },
  'permission-blocked': { title: 'Nearby devices is blocked', action: 'Open settings' },
  unsupported: { title: 'Nearby is not available here', action: 'Use QR instead' },
}

export default function NearbyScreen() {
  const { width } = useWindowDimensions()
  const size = Math.min(330, width - 40)
  const draft = useGiftDraft()
  const signAndHand = useSignAndHand()
  const peers = useEngine((s) => s.peers)
  const wallet = useEngine((s) => s.wallet)
  const transport = useEngine((s) => s.settings.transport)
  const tStatus = useEngine((s) => s.transportStatus)
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [phase, setPhase] = useState<'idle' | 'asking' | 'signing'>('idle')
  const [code, setCode] = useState<string | null>(null)
  useEffect(() => () => cancelOffers(), [])
  const issue = transport === 'off' ? 'unsupported' : radioIssueOf(tStatus)

  const drop = async (p: (typeof peers)[number]) => {
    if (!p.receiving || busy) return
    setErr(null)
    setCode(null)
    setBusy(p.id)
    try {
      // Ask first: their phone shows the offer and their own code; only their accept carries the wallet.
      setPhase('asking')
      const acc = await sendOffer(p.id, draft.usd, draft.symbol)
      setCode(fingerprint(acc.wallet))
      setPhase('signing')
      const packet = await signAndHand(draft, { peerId: p.id, name: p.name, wallet: acc.wallet })
      router.replace(`/envelope/${packet.id}`)
    } catch (e) {
      setErr(friendlyError(e))
    } finally {
      setBusy(null)
      setPhase('idle')
    }
  }

  const fix = () => {
    if (!issue) return
    if (issue === 'unsupported') return router.replace('/scan')
    if (issue === 'permission') return restartTransport()
    fixRadioIssue(issue)
  }

  return (
    <Page>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }}>
        <RoundIcon icon="arrow-back" label="Back" onPress={() => router.back()} />
        <Text style={{ fontFamily: F.b, fontSize: 15, color: C.text }}>${(draft.usd || 0).toFixed(2)}</Text>
        <View style={{ width: 44 }} />
      </View>

      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: size, height: size }}>
          <Radar
            size={size}
            center={
              <View style={{ width: 60, height: 60, borderRadius: 18, backgroundColor: C.red, alignItems: 'center', justifyContent: 'center' }}>
                <Logo inverted />
              </View>
            }
          />
          {peers.slice(0, SLOTS.length).map((p, i) => {
            const slot = SLOTS[i]
            const rad = (slot.a * Math.PI) / 180
            const can = !!p.receiving
            const bubble = can ? 64 : 52
            const x = size / 2 + Math.cos(rad) * slot.r * size - bubble / 2
            const y = size / 2 + Math.sin(rad) * slot.r * size - bubble / 2
            return (
              <Pressable key={p.id} onPress={() => drop(p)} disabled={!can || !!busy} style={{ position: 'absolute', left: x, top: y, width: bubble + 20, marginLeft: -10, alignItems: 'center' }}>
                <PeerBubble label={initial(p.name)} name={busy === p.id && code ? `${p.name} ${code}` : p.name} halo={can && (busy === p.id || i === 0)} dim={!can} size={bubble} />
              </Pressable>
            )
          })}
        </View>
      </View>

      <View style={{ alignItems: 'center', gap: 14, minHeight: 120 }}>
        {issue ? (
          <>
            <Text style={{ fontFamily: F.xb, fontSize: 22, letterSpacing: -0.4, color: C.text }}>{ISSUE_TEXT[issue]?.title ?? 'Radio problem'}</Text>
            <Btn title={ISSUE_TEXT[issue]?.action ?? 'Retry'} onPress={fix} style={{ alignSelf: 'stretch' }} />
          </>
        ) : (
          <>
            <Text style={{ fontFamily: F.xb, fontSize: 22, letterSpacing: -0.4, color: C.text }}>
              {phase === 'asking' ? 'Waiting for them to accept' : phase === 'signing' ? 'Codes match? Sign' : peers.some((p) => p.receiving) ? 'Tap a phone' : 'Looking for phones…'}
            </Text>
            {code ? <Text style={{ fontSize: 30 }}>{code}</Text> : null}
            {!code && phase === 'idle' ? (
              peers.some((p) => p.receiving) ? (
                <Text style={{ fontFamily: F.sb, fontSize: 13, color: C.muted }}>Ask them to open Receive</Text>
              ) : (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.surface, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10 }}>
                  <Icon name="move-to-inbox" size={16} color={C.gold} />
                  <Text style={{ fontFamily: F.b, fontSize: 14, color: C.text }}>Ask them to open Receive</Text>
                </View>
              )
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Icon name="bluetooth" size={14} color={C.muted} />
              <Text style={{ fontFamily: F.sb, fontSize: 13, color: C.muted }}>No internet needed</Text>
            </View>
            {!peers.length ? <Btn title="Use a QR code instead" kind="text" onPress={() => router.replace('/scan')} /> : null}
          </>
        )}
        {err ? <Text style={{ fontFamily: F.sb, fontSize: 12.5, color: C.link, textAlign: 'center' }}>{err}</Text> : null}
        {getState().settings.transport === 'sim' ? <Text style={{ fontFamily: F.sb, fontSize: 11, color: C.gold }}>Simulated radio (test hub)</Text> : null}
      </View>
    </Page>
  )
}
