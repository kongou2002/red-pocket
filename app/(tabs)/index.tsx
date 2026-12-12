import React, { useMemo, useState } from 'react'
import { Pressable, View } from 'react-native'
import { router } from 'expo-router'
import { MaterialIcons } from '@expo/vector-icons'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { GiftComposer, OfflineKit, useGiftDraft, useSignAndHand } from '@/components/give-form'
import { Btn, C, Card, H, HopPath, Screen, T, short } from '@/components/rp'
import { addressOf, readyNonce, useEngine } from '@/lib/engine'

export default function GiveScreen() {
  const { account, connect } = useMobileWallet()
  const draft = useGiftDraft()
  const peers = useEngine((s) => s.peers)
  const packets = useEngine((s) => s.packets)
  const sent = useMemo(() => Object.values(packets).filter((r) => r.role === 'giver').sort((a, b) => b.firstSeen - a.firstSeen), [packets])
  const signAndHand = useSignAndHand()
  const [busyPeer, setBusyPeer] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const receivers = peers.filter((p) => p.receiving && p.wallet && p.wallet !== addressOf(account))
  const canGive = !!account && draft.ok && !!readyNonce()

  const drop = async (peer: (typeof receivers)[number]) => {
    setErr(null)
    setBusyPeer(peer.id)
    try {
      const packet = await signAndHand(draft, { peerId: peer.id, name: peer.name, wallet: peer.wallet! })
      router.push(`/envelope/${packet.id}`)
    } catch (e: any) {
      setErr(e?.message ?? String(e))
    } finally {
      setBusyPeer(null)
    }
  }

  return (
    <Screen title="Red Pocket" subtitle="Drop a red envelope to the phone next to you. No internet needed.">
      {!account ? (
        <Card tone="gold">
          <H>Connect your wallet</H>
          <T small>Red Pocket signs gifts with your own wallet through Mobile Wallet Adapter. Red Pocket never holds your funds.</T>
          <Btn title="Connect wallet" icon="account-balance-wallet" onPress={() => connect().catch((e) => setErr(String(e?.message ?? e)))} />
        </Card>
      ) : null}

      <OfflineKit />
      <GiftComposer draft={draft} />

      <Card tone="red">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <MaterialIcons name="wifi-tethering" size={26} color={C.gold} />
          <H style={{ color: '#fff', flex: 1 }}>Drop nearby</H>
        </View>
        <T small style={{ color: C.goldSoft }}>
          Phones in Receive mode appear here. Tap one: your wallet signs the gift (sign only), and the signed envelope goes straight to
          that phone. Whoever reaches the internet first settles it.
        </T>
        {receivers.length === 0 ? (
          <T style={{ color: '#fff' }}>Looking for phones in Receive mode…</T>
        ) : (
          receivers.map((p) => (
            <Pressable
              key={p.id}
              disabled={!canGive || !!busyPeer}
              onPress={() => drop(p)}
              style={({ pressed }) => ({
                backgroundColor: pressed ? C.goldSoft : '#fff',
                borderRadius: 14,
                padding: 14,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                opacity: canGive ? 1 : 0.5,
              })}
            >
              <MaterialIcons name="smartphone" size={28} color={C.red} />
              <View style={{ flex: 1 }}>
                <T bold>{p.name}</T>
                <T small muted>
                  {short(p.wallet, 5)} · {p.online ? 'online' : 'offline'}
                </T>
              </View>
              <T bold style={{ color: C.red }}>{busyPeer === p.id ? 'Signing…' : 'Drop'}</T>
            </Pressable>
          ))
        )}
        {!canGive && account ? (
          <T small style={{ color: C.goldSoft }}>
            {!readyNonce() ? 'Prepare the offline kit first.' : !draft.ok ? 'Pick a giftable token you hold enough of.' : ''}
          </T>
        ) : null}
        {err ? <T small style={{ color: '#fff', fontWeight: '700' }}>{err}</T> : null}
      </Card>

      <Btn title="Scan a receive code (QR)" kind="ghost" icon="qr-code-scanner" onPress={() => router.push('/scan')} />

      {sent.length ? (
        <Card>
          <H>Sent envelopes</H>
          {sent.map((r) => (
            <Pressable key={r.packet.id} onPress={() => router.push(`/envelope/${r.packet.id}`)} style={{ gap: 6, paddingVertical: 6 }}>
              <T bold>
                To {r.packet.meta.to?.name} · {r.packet.meta.symbol} ·{' '}
                <T bold style={{ color: r.status === 'confirmed' ? C.green : r.status === 'failed' ? C.red : C.amber }}>{r.status}</T>
              </T>
              <HopPath hops={r.receipt?.route ?? r.packet.hopPath} receipt={r.receipt} pending />
            </Pressable>
          ))}
        </Card>
      ) : null}
    </Screen>
  )
}
