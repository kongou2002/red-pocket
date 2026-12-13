import React, { useMemo } from 'react'
import { Pressable, View } from 'react-native'
import { router } from 'expo-router'
import { MaterialIcons } from '@expo/vector-icons'
import { Attribution, C, Card, H, HopPath, Screen, T, short, useTick } from '@/components/rp'
import { useEngine } from '@/lib/engine'

export default function MeshScreen() {
  useTick()
  const transport = useEngine((s) => s.settings.transport)
  const tStatus = useEngine((s) => s.transportStatus)
  const peers = useEngine((s) => s.peers)
  const online = useEngine((s) => s.online)
  const passport = useEngine((s) => s.passport)
  const packetMap = useEngine((s) => s.packets)
  const packets = useMemo(() => Object.values(packetMap).sort((a, b) => b.firstSeen - a.firstSeen), [packetMap])
  const logLines = useEngine((s) => s.log)

  return (
    <Screen title="Mesh" subtitle="Envelopes hop phone to phone until one reaches the internet.">
      <Card tone={transport === 'sim' ? 'gold' : undefined}>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <MaterialIcons name={transport === 'sim' ? 'settings-input-antenna' : 'bluetooth'} size={22} color={C.red} />
          <H style={{ flex: 1 }}>{transport === 'sim' ? 'Simulated radio' : transport === 'nearby' ? 'Nearby Connections' : 'Radio off'}</H>
          <T small bold>{tStatus}</T>
        </View>
        {transport === 'sim' ? (
          <T small>
            SIMULATION: frames travel through a hub on the host computer (the Go meshsim tool, reached over adb), and only between phones declared as
            neighbours. It stands in for Bluetooth so multi-hop relaying can be shown on emulators. Internet on offline phones is really off.
          </T>
        ) : transport === 'nearby' ? (
          <T small>Google Play services Nearby Connections (Bluetooth, BLE, Wi-Fi), strategy P2P_CLUSTER. Real radios; no host computer involved.</T>
        ) : null}
        <T small muted>
          This phone: {online ? 'online (submits each envelope to the Solana network it was signed for)' : 'offline (stores and forwards)'}
        </T>
      </Card>

      <Card>
        <H>In range ({peers.length})</H>
        {peers.length === 0 ? <T muted>No phones in range.</T> : null}
        {peers.map((p) => (
          <View key={p.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <MaterialIcons name="smartphone" size={22} color={p.online ? C.green : C.amber} />
            <T bold style={{ flex: 1 }}>
              {p.name}
            </T>
            <T small muted>
              {p.online ? 'online' : 'offline'}
              {p.receiving ? ` · receiving ${short(p.wallet, 4)}` : ''}
            </T>
          </View>
        ))}
      </Card>

      <Card>
        <H>Packets ({packets.length})</H>
        <T small muted>Each packet = signed transaction + the signed CoinGecko snapshot that priced it + hop path + TTL.</T>
        {packets.map((r) => (
          <Pressable key={r.packet.id} onPress={() => router.push(`/envelope/${r.packet.id}`)} style={{ gap: 6, paddingVertical: 6, borderTopWidth: 1, borderTopColor: C.line }}>
            <T small bold>
              {r.role.toUpperCase()} · {short(r.packet.id, 6)} · ttl {r.packet.ttl} ·{' '}
              <T small bold style={{ color: r.status === 'confirmed' ? C.green : r.status === 'failed' ? C.red : C.amber }}>{r.status}</T>
            </T>
            <HopPath hops={r.receipt?.route ?? r.packet.hopPath} receipt={r.receipt} pending />
            {r.packet.latestQuote ? <T small muted>Carries a fresher CoinGecko quote picked up on the way</T> : null}
          </Pressable>
        ))}
      </Card>

      <Card>
        <H>Log</H>
        {logLines.slice(0, 30).map((l, i) => (
          <T key={i} small muted>
            {new Date(l.at).toLocaleTimeString()} {l.text}
          </T>
        ))}
      </Card>
      <Attribution fetchedAt={passport?.fetchedAt} via={passport?.source === 'mesh' ? passport.via : null} />
    </Screen>
  )
}
