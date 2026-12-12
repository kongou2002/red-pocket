import React, { useState } from 'react'
import { TextInput, View } from 'react-native'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { Btn, C, Card, Chip, H, Screen, T, short } from '@/components/rp'
import { addressOf, fetchPassport, rename, resetLocalData, updateSettings, useEngine } from '@/lib/engine'
import { PASSPORT_PUBKEY } from '@/shared/tokens'

const input = { borderWidth: 1, borderColor: C.line, borderRadius: 12, padding: 12, fontSize: 15, color: C.ink, backgroundColor: C.paper }

export default function SettingsScreen() {
  const { account, connect, disconnect } = useMobileWallet()
  const me = useEngine((s) => s.me)
  const settings = useEngine((s) => s.settings)
  const [name, setName] = useState(me.name)
  const [proxy, setProxy] = useState(settings.proxyUrl)
  const [sim, setSim] = useState(settings.simUrl)
  return (
    <Screen title="Settings" subtitle="Devnet only. No keys live in this app.">
      <Card>
        <H>Wallet (Mobile Wallet Adapter)</H>
        <T small muted>{account ? addressOf(account) : 'Not connected'}</T>
        {account ? <Btn title="Disconnect" kind="ghost" onPress={() => disconnect()} /> : <Btn title="Connect wallet" onPress={() => connect()} />}
      </Card>
      <Card>
        <H>This phone</H>
        <TextInput value={name} onChangeText={setName} style={input} placeholder="Name shown to nearby phones" />
        <Btn title="Save name" kind="ghost" onPress={() => rename(name)} />
      </Card>
      <Card>
        <H>Radio</H>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Chip label="Nearby" sub="real phones" active={settings.transport === 'nearby'} onPress={() => updateSettings({ transport: 'nearby' })} />
          <Chip label="Simulated" sub="emulators" active={settings.transport === 'sim'} onPress={() => updateSettings({ transport: 'sim' })} />
          <Chip label="Off" active={settings.transport === 'off'} onPress={() => updateSettings({ transport: 'off' })} />
        </View>
        <T small muted>Simulated radio hub URL (reached through adb reverse)</T>
        <TextInput value={sim} onChangeText={setSim} autoCapitalize="none" style={input} />
        <Btn title="Save hub URL" kind="ghost" onPress={() => updateSettings({ simUrl: sim.trim() })} />
      </Card>
      <Card>
        <H>Red Pocket API</H>
        <T small muted>
          CoinGecko is called only by the Red Pocket API, a Go service that keeps the API key on the server. Snapshots are verified against the pinned key{' '}
          {short(PASSPORT_PUBKEY, 6)}.
        </T>
        <TextInput value={proxy} onChangeText={setProxy} autoCapitalize="none" style={input} />
        <Btn
          title="Save and fetch prices"
          kind="ghost"
          onPress={() => {
            updateSettings({ proxyUrl: proxy.trim().replace(/\/$/, '') })
            fetchPassport()
          }}
        />
      </Card>
      <Card>
        <H>Local data</H>
        <T small muted>Clears envelopes, receipts, nonce slots and cached prices on this phone (nothing on-chain changes).</T>
        <Btn title="Reset local data" kind="ghost" onPress={resetLocalData} />
      </Card>
    </Screen>
  )
}
