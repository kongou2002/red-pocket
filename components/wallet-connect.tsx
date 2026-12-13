// "Connect a wallet" card used by onboarding, Give and Receive. Handles the no-wallet-installed case.
import React, { useState } from 'react'
import { View } from 'react-native'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { friendlyError, isNoWalletError, openStore, WALLET_APPS } from '@/lib/wallet'
import { Btn, C, Card, H, T } from './rp'

export function WalletHelp() {
  return (
    <T small muted>
      Works with Phantom, Solflare or the Seeker's built-in wallet: any wallet that supports Solana Mobile Wallet Adapter. Red Pocket never holds your
      keys or funds. (The Solana Mobile Fake Wallet is for tests only.)
    </T>
  )
}

export function InstallWallet() {
  return (
    <View style={{ gap: 8 }}>
      <T small bold>No wallet app found on this phone. Install one, then come back:</T>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {WALLET_APPS.map((w) => (
          <Btn key={w.pkg} title={`Get ${w.name}`} kind="ghost" icon="get-app" onPress={() => openStore(w.pkg)} style={{ flex: 1 }} />
        ))}
      </View>
    </View>
  )
}

export function useConnect() {
  const { account, connect } = useMobileWallet()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [noWallet, setNoWallet] = useState(false)
  const run = async () => {
    setErr(null)
    setNoWallet(false)
    setBusy(true)
    try {
      return await connect()
    } catch (e) {
      if (isNoWalletError(e)) setNoWallet(true)
      else setErr(friendlyError(e))
      return null
    } finally {
      setBusy(false)
    }
  }
  return { account, run, busy, err, noWallet }
}

export function ConnectWalletCard({ title = 'Connect your wallet', why }: { title?: string; why?: string }) {
  const c = useConnect()
  if (c.account) return null
  return (
    <Card tone="gold">
      <H>{title}</H>
      {why ? <T small>{why}</T> : null}
      <WalletHelp />
      <Btn title="Connect wallet" icon="account-balance-wallet" busy={c.busy} onPress={c.run} />
      {c.noWallet ? <InstallWallet /> : null}
      {c.err ? <T small style={{ color: C.red }}>{c.err}</T> : null}
    </Card>
  )
}
