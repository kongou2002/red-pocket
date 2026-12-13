// Receive (pushed from Home): you're visible to nearby givers; a QR code as the fallback. Incoming envelopes open by themselves.
import React, { useCallback } from 'react'
import { useFocusEffect } from 'expo-router'
import { Pressable, Text, View } from 'react-native'
import QRCode from 'react-qr-code'
import { useWallet } from '@/lib/signer'
import { BackButton, Page, C, F, StatusChip, short } from '@/components/rp'
import { fingerprint } from '@/shared/peers'
import { ConnectWalletCard } from '@/components/wallet-connect'
import { addressOf, displayName, setReceiving, useEngine } from '@/lib/engine'

export default function ReceiveScreen() {
  // Visible to nearby givers only while this screen is open (and at most 2 minutes, see setReceiving).
  useFocusEffect(
    useCallback(() => {
      setReceiving(true)
      return () => setReceiving(false)
    }, []),
  )
  const { account } = useWallet()
  const receiving = useEngine((s) => s.receiving)
  useEngine((s) => s.me.name)
  const wallet = addressOf(account)
  const link = wallet ? `redpocket://to?w=${wallet}&n=${encodeURIComponent(displayName())}` : ''
  return (
    <Page>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }}>
        <BackButton />
        <StatusChip />
      </View>
      {!wallet ? (
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <ConnectWalletCard title="Connect a wallet to receive" />
        </View>
      ) : (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 22 }}>
          <Text style={{ fontFamily: F.xb, fontSize: 28, letterSpacing: -0.6, color: C.text }}>Hold phones together</Text>
          <View style={{ backgroundColor: C.white, padding: 16, borderRadius: 22 }}>
            <QRCode value={link} size={200} fgColor={C.bg} />
          </View>
          <View style={{ alignItems: 'center', gap: 4 }}>
            <Text style={{ fontFamily: F.b, fontSize: 16, color: C.text }}>{displayName()}</Text>
            <Text style={{ fontFamily: F.sb, fontSize: 12.5, color: C.muted }}>{short(wallet, 5)}</Text>
            <Text style={{ fontFamily: F.sb, fontSize: 12.5, color: C.muted, marginTop: 8 }}>Your code</Text>
            <Text style={{ fontSize: 30 }}>{fingerprint(wallet)}</Text>
          </View>
          <Pressable
            onPress={() => setReceiving(!receiving)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.surface, borderRadius: 999, paddingHorizontal: 14, minHeight: 44 }}
          >
            <View style={{ width: 8, height: 8, borderRadius: 999, backgroundColor: receiving ? C.success : C.muted }} />
            <Text style={{ fontFamily: F.sb, fontSize: 13, color: receiving ? C.text : C.muted }}>{receiving ? 'Visible to nearby givers' : 'Hidden from nearby givers'}</Text>
          </Pressable>
        </View>
      )}
    </Page>
  )
}
