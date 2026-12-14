// Back up the in-app wallet: the secret key is read from the Android Keystore only after the person asks, shown
// on screen (importable into Phantom or Solflare), and never stored or logged anywhere else.
import React, { useState } from 'react'
import { Text, View } from 'react-native'
import { rpAlert } from '@/components/sheet'
import * as Clipboard from 'expo-clipboard'
import { Btn, C, F, Page, BackButton } from '@/components/rp'
import { Icon } from '@/components/icons'
import { revealLocalSecret, useWallet } from '@/lib/signer'

export default function Backup() {
  const w = useWallet()
  const [secret, setSecret] = useState<string | null>(null)
  const reveal = () =>
    rpAlert('Show your secret key?', 'Anyone who sees it can take everything in this wallet. Make sure nobody is looking and nothing is recording the screen.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Show it', style: 'destructive', onPress: async () => setSecret(await revealLocalSecret()) },
    ])
  return (
    <Page>
      <View style={{ minHeight: 44, justifyContent: 'center' }}>
        <BackButton />
      </View>
      <View style={{ flex: 1, justifyContent: 'center', gap: 16 }}>
        <View style={{ width: 56, height: 56, borderRadius: 18, backgroundColor: C.surface, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="shield" size={28} color={C.gold} />
        </View>
        <Text style={{ fontFamily: F.xb, fontSize: 28, letterSpacing: -0.6, color: C.text }}>Back up your wallet</Text>
        {w.kind !== 'local' ? (
          <Text style={{ fontFamily: F.r, fontSize: 15, color: C.muted }}>This phone uses your wallet app, so the recovery phrase is backed up there.</Text>
        ) : (
          <>
            <Text style={{ fontFamily: F.r, fontSize: 15, lineHeight: 21, color: C.muted }}>
              Your in-app wallet's key is kept in this phone's secure Keystore. If you lose the phone or uninstall the app, it is gone. Write it down or import it into
              Phantom or Solflare ("Import private key").
            </Text>
            {secret ? (
              <View style={{ backgroundColor: C.surface, borderRadius: 18, padding: 16, gap: 10 }}>
                <Text selectable style={{ fontFamily: F.m, fontSize: 13, lineHeight: 19, color: C.text }}>
                  {secret}
                </Text>
                <Btn
                  title="Copy"
                  kind="secondary"
                  onCard
                  icon="copy"
                  onPress={async () => {
                    await Clipboard.setStringAsync(secret)
                    setTimeout(() => Clipboard.setStringAsync('').catch(() => {}), 60_000) // don't leave it on the clipboard
                  }}
                />
              </View>
            ) : null}
          </>
        )}
      </View>
      {w.kind === 'local' && !secret ? <Btn title="Show secret key" onPress={reveal} /> : null}
      {secret ? <Btn title="Done" onPress={() => setSecret(null)} /> : null}
    </Page>
  )
}
