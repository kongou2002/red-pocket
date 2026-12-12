import React, { useMemo } from 'react'
import { Pressable, Switch, View } from 'react-native'
import { router } from 'expo-router'
import { MaterialIcons } from '@expo/vector-icons'
import QRCode from 'react-qr-code'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { Btn, C, Card, H, HopPath, Screen, T, short } from '@/components/rp'
import { addressOf, setReceiving, useEngine } from '@/lib/engine'

export default function ReceiveScreen() {
  const { account, connect } = useMobileWallet()
  const receiving = useEngine((s) => s.receiving)
  const me = useEngine((s) => s.me)
  const packets = useEngine((s) => s.packets)
  const inbox = useMemo(() => Object.values(packets).filter((r) => r.role === 'receiver').sort((a, b) => b.firstSeen - a.firstSeen), [packets])
  const wallet = addressOf(account)
  const link = wallet ? `redpocket://to?w=${wallet}&n=${encodeURIComponent(me.name)}` : ''

  return (
    <Screen title="Receive" subtitle="Hold your phone near the giver. Shake to open.">
      {!wallet ? (
        <Card tone="gold">
          <H>Connect a wallet to receive</H>
          <T small>The giver needs your address to sign the envelope to you. Your wallet never signs anything to receive.</T>
          <Btn title="Connect wallet" icon="account-balance-wallet" onPress={() => connect()} />
        </Card>
      ) : null}

      <Card tone="red">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <MaterialIcons name="sensors" size={28} color={C.gold} />
          <View style={{ flex: 1 }}>
            <H style={{ color: '#fff' }}>Ready to receive</H>
            <T small style={{ color: C.goldSoft }}>
              {receiving ? `Visible to nearby givers as ${me.name} · ${short(wallet, 5)}` : 'Turn on so a nearby giver can find you'}
            </T>
          </View>
          <Switch value={receiving} disabled={!wallet} onValueChange={setReceiving} trackColor={{ true: C.gold, false: '#ccc' }} thumbColor="#fff" />
        </View>
      </Card>

      <Card>
        <H>Inbox</H>
        {inbox.length === 0 ? <T muted>No envelopes yet.</T> : null}
        {inbox.map((r) => (
          <Pressable
            key={r.packet.id}
            onPress={() => router.push(`/envelope/${r.packet.id}`)}
            style={{ flexDirection: 'row', gap: 12, alignItems: 'center', paddingVertical: 8 }}
          >
            <View style={{ width: 46, height: 60, borderRadius: 8, backgroundColor: C.red, alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: C.gold }} />
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              <T bold>
                From {r.packet.meta.from?.name ?? 'someone'} · {r.opened ? r.packet.meta.symbol : 'tap and shake to open'}
              </T>
              <HopPath hops={r.receipt?.route ?? r.packet.hopPath} receipt={r.receipt} pending />
            </View>
          </Pressable>
        ))}
      </Card>

      {wallet ? (
        <Card>
          <H>Or show your receive code</H>
          <T small muted>Fallback when radios are off: the giver scans this, then shows you the envelope as a QR.</T>
          <View style={{ alignItems: 'center', padding: 12, backgroundColor: '#fff' }}>
            <QRCode value={link} size={180} fgColor={C.ink} />
          </View>
        </Card>
      ) : null}
    </Screen>
  )
}
