import React, { useState } from 'react'
import { TextInput, View } from 'react-native'
import { rpAlert } from '@/components/sheet'
import { BUILD_MARK, DEV_BUILD } from '@/lib/dev'
import { isAllowedApiUrl } from '@/shared/settings-policy'
import { useWallet } from '@/lib/signer'
import { router } from 'expo-router'
import { OfflineKit } from '@/components/give-form'
import { Btn, C, Card, Chip, F, H, Screen, T, short } from '@/components/rp'
import { addressOf, fetchPassport, rename, resetLocalData, setOnboarded, updateSettings, useEngine } from '@/lib/engine'
import { CLUSTERS, PASSPORT_PUBKEY, USDC_MAINNET_MINT } from '@/shared/tokens'

const input = { borderRadius: 14, paddingHorizontal: 14, minHeight: 48, fontSize: 15, fontFamily: F.m, color: C.text, backgroundColor: C.surface2 }

export default function SettingsScreen() {
  const { account, connect, disconnect, kind } = useWallet()
  const me = useEngine((s) => s.me)
  const settings = useEngine((s) => s.settings)
  const [name, setName] = useState(me.name)
  const [proxy, setProxy] = useState(settings.proxyUrl)
  const [sim, setSim] = useState(settings.simUrl)
  return (
    <Screen title="Settings" subtitle="No keys live in this app. Your wallet signs everything.">
      <OfflineKit />
      <Card>
        <H>Network</H>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Chip label="Mainnet" sub="real SOL + USDC" active={settings.cluster === 'mainnet-beta'} onPress={() => updateSettings({ cluster: 'mainnet-beta' })} />
          <Chip label="Devnet" sub="test funds" active={settings.cluster === 'devnet'} onPress={() => updateSettings({ cluster: 'devnet' })} />
        </View>
        <T small muted>
          {settings.cluster === 'mainnet-beta'
            ? `Real money. Gifts move SOL or USDC (${short(USDC_MAINNET_MINT, 4)}) from your wallet; your wallet pays nonce rent and fees. Red Pocket never holds funds.`
            : 'Devnet: free test SOL and test USDC from the in-app faucet. Use this to try Red Pocket without real money.'}
        </T>
        <T small muted>Offline kits and balances are kept per network. Now on Solana {CLUSTERS[settings.cluster].label}.</T>
      </Card>
      <Card>
        <H>{kind === 'local' ? 'Wallet (in-app)' : 'Wallet (Mobile Wallet Adapter)'}</H>
        <T small muted>{account ? addressOf(account) : 'Not connected'}</T>
        {kind === 'local' ? null : account ? <Btn title="Disconnect" kind="secondary" onPress={() => disconnect()} /> : <Btn title="Connect wallet" onPress={() => connect()} />}
      </Card>
      <Card>
        <H>This phone</H>
        <TextInput value={name} onChangeText={setName} style={input} placeholder="Name shown to nearby phones" placeholderTextColor={C.muted} />
        <Btn title="Save name" kind="secondary" onPress={() => rename(name)} />
        <Btn title="Mesh and radio details" kind="secondary" icon="hub" onPress={() => router.push('/mesh')} />
        <Btn title="History" kind="secondary" icon="history" onPress={() => router.navigate('/activity')} />
      </Card>
      <Card>
        <H>Radio</H>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Chip label="Nearby" sub="real phones" active={settings.transport === 'nearby'} onPress={() => updateSettings({ transport: 'nearby' })} />
          {DEV_BUILD ? <Chip label="Simulated" sub="emulators" active={settings.transport === 'sim'} onPress={() => updateSettings({ transport: 'sim' })} /> : null}
          <Chip label="Off" active={settings.transport === 'off'} onPress={() => updateSettings({ transport: 'off' })} />
        </View>
        {DEV_BUILD ? (
          <>
            <T small muted>Simulated radio hub URL (dev builds only)</T>
            <TextInput value={sim} onChangeText={setSim} autoCapitalize="none" style={input} placeholderTextColor={C.muted} />
            <Btn title="Save hub URL" kind="secondary" onPress={() => updateSettings({ simUrl: sim.trim() })} />
          </>
        ) : null}
      </Card>
      <Card>
        <H>Red Pocket API</H>
        <T small muted>
          CoinGecko is called only by the Red Pocket API, a Go service that keeps the API key on the server. Snapshots are verified against the pinned key{' '}
          {short(PASSPORT_PUBKEY, 6)}.
        </T>
        <TextInput value={proxy} onChangeText={setProxy} autoCapitalize="none" style={input} placeholderTextColor={C.muted} />
        <Btn
          title="Save and fetch prices"
          kind="secondary"
          onPress={() => {
            const url = proxy.trim().replace(/\/$/, '')
            const save = () => {
              updateSettings({ proxyUrl: url })
              fetchPassport()
            }
            if (isAllowedApiUrl(url)) return save()
            rpAlert(
              'Use a different API?',
              `${url} is not the Red Pocket API. It could show you wrong prices and balances. Settlement proofs are still checked against the pinned Red Pocket key. Only do this for testing.`,
              [{ text: 'Cancel', style: 'cancel' }, { text: 'Use it', style: 'destructive', onPress: save }],
            )
          }}
        />
      </Card>
      <Card>
        <H>Local data</H>
        <T small muted>Clears envelopes, receipts and cached prices on this phone (nothing on-chain changes). Nonce accounts stay listed so their rent can still be reclaimed.</T>
        <Btn title="Reset local data" kind="secondary" onPress={resetLocalData} />
        <Btn
          title="Show the welcome again"
          kind="secondary"
          onPress={() => {
            setOnboarded(false)
            router.replace('/welcome')
          }}
        />
      </Card>
      <T small muted style={{ textAlign: 'center', marginTop: 8 }}>{BUILD_MARK}</T>
    </Screen>
  )
}
