// First run: envelope art + two choices, then a name, free test money (devnet) and 3 offline envelopes.
import React, { useState } from 'react'
import { Text, TextInput, View } from 'react-native'
import { router } from 'expo-router'
import { FanEnvelopes } from '@/components/art'
import { useKit } from '@/components/give-form'
import { Btn, C, F, Page, useKeyboardHeight } from '@/components/rp'
import { InstallWallet, useConnect } from '@/components/wallet-connect'
import { rename, setOnboarded, useEngine } from '@/lib/engine'
import { createLocalWallet } from '@/lib/signer'

type Step = 'hero' | 'name' | 'fund' | 'kit'
const sol = (l: number) => `${(l / 1e9).toFixed(l < 1e7 ? 4 : 3)} SOL`

function Title({ children, sub }: { children: React.ReactNode; sub?: string }) {
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ fontFamily: F.xb, fontSize: 32, letterSpacing: -1, lineHeight: 34, color: C.text }}>{children}</Text>
      {sub ? <Text style={{ fontFamily: F.r, fontSize: 16, color: C.muted }}>{sub}</Text> : null}
    </View>
  )
}
const Small = ({ children, color = C.muted }: { children: React.ReactNode; color?: string }) => (
  <Text style={{ fontFamily: F.sb, fontSize: 12.5, color, textAlign: 'center' }}>{children}</Text>
)

export default function Welcome() {
  const me = useEngine((s) => s.me)
  const [step, setStep] = useState<Step>('hero')
  const [tryFree, setTryFree] = useState(false)
  const [name, setName] = useState(me.name)
  const c = useConnect()
  const kit = useKit()
  const kb = useKeyboardHeight()
  const devnet = kit.cluster === 'devnet'
  const finish = () => {
    setOnboarded(true)
    router.replace('/')
  }
  const connectThen = async (free: boolean) => {
    setTryFree(free)
    if (c.account || (await c.run())) setStep('name')
  }
  const [creating, setCreating] = useState(false)
  // In-app wallet: a fresh keypair kept only in the Android Keystore (backup from Profile).
  const startLocal = async () => {
    setCreating(true)
    try {
      await createLocalWallet()
      setTryFree(devnet)
      setStep('name')
    } finally {
      setCreating(false)
    }
  }
  const afterName = () => {
    rename(name)
    setStep(devnet && (tryFree || kit.lamports < 5_000_000) ? 'fund' : 'kit')
  }

  if (step === 'hero') {
    return (
      <Page>
        <View style={{ flex: 1, justifyContent: 'center', gap: 28 }}>
          <FanEnvelopes />
          <Title sub="Even with no internet.">{'Give money\nby tapping phones.'}</Title>
        </View>
        <View style={{ gap: 10 }}>
          {c.noWallet ? <InstallWallet /> : null}
          {c.err ? <Small color={C.link}>{c.err}</Small> : null}
          <Btn title="Connect wallet" icon="wallet" busy={c.busy} onPress={() => connectThen(false)} />
          <Small color="#6E625F">Seed Vault · Phantom · Solflare</Small>
          <Btn title="Start without a wallet" kind="secondary" busy={creating} onPress={startLocal} />
        </View>
      </Page>
    )
  }

  if (step === 'name') {
    return (
      <Page style={{ paddingBottom: 20 + (kb ? kb + 28 : 0) }}>
        <View style={{ flex: 1, justifyContent: 'center', gap: 22 }}>
          <Title sub="Shown to phones nearby.">{'Your name'}</Title>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Name"
            placeholderTextColor={C.muted}
            maxLength={16}
            autoFocus
            onSubmitEditing={() => name.trim() && afterName()}
            style={{ fontFamily: F.b, fontSize: 28, color: C.text, backgroundColor: C.surface, borderRadius: 18, paddingHorizontal: 18, minHeight: 64 }}
          />
        </View>
        <Btn title="Continue" disabled={!name.trim()} onPress={afterName} />
      </Page>
    )
  }

  if (step === 'fund') {
    return (
      <Page>
        <View style={{ flex: 1, justifyContent: 'center', gap: 22 }}>
          <Title sub="Devnet test SOL, USDC, BONK and WIF. Free, once a day.">{'Free test money'}</Title>
          <Small>{kit.balancesAt ? `Wallet: ${sol(kit.lamports)}` : kit.online ? 'Checking wallet…' : 'Offline'}</Small>
          {kit.err ? <Small color={C.link}>{kit.err}</Small> : null}
        </View>
        <View style={{ gap: 6 }}>
          <Btn title="Get test money" icon="hand-coins" busy={kit.busy === 'fund'} disabled={!kit.online || !!kit.busy} onPress={async () => (await kit.run('fund')) && setStep('kit')} />
          <Btn title={kit.lamports > 0 ? 'Continue' : 'Skip'} kind="secondary" onPress={() => setStep('kit')} />
        </View>
      </Page>
    )
  }

  return (
    <Page>
      <View style={{ flex: 1, justifyContent: 'center', gap: 22 }}>
        <Title sub="So you can give with no internet.">{'Ready 3\nenvelopes'}</Title>
        {kit.cost ? <Small>{`Your wallet pays ${sol(kit.cost.totalLamports)} (rent refunded later). We never hold funds.`}</Small> : null}
        {kit.err ? <Small color={C.link}>{kit.err}</Small> : null}
      </View>
      <View style={{ gap: 6 }}>
        {kit.ready ? (
          <Btn title="Start giving" onPress={finish} />
        ) : (
          <Btn title="Prepare envelopes" icon="bolt" busy={kit.busy === 'kit'} disabled={!kit.online || !!kit.busy || !kit.account} onPress={async () => (await kit.run('kit')) && finish()} />
        )}
        <Btn title="Only receiving? Skip" kind="secondary" onPress={finish} />
      </View>
    </Page>
  )
}
