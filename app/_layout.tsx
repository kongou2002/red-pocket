import { PortalHost } from '@rn-primitives/portal'
import { Stack, router } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import 'react-native-reanimated'
import * as SplashScreen from 'expo-splash-screen'
import { useEffect, useRef } from 'react'
import { View } from 'react-native'
import { loadLocalWallet, useWallet } from '@/lib/signer'
import { AppProviders } from '@/components/app-providers'
import { OfferSheet } from '@/components/offer-sheet'
import { SheetHost } from '@/components/sheet'
import { addressOf, boot, getState, setWallet, useEngine } from '@/lib/engine'
import { C } from '@/components/rp'

SplashScreen.preventAutoHideAsync()

function WalletBridge() {
  const { account, loaded } = useWallet()
  const address = addressOf(account)
  useEffect(() => {
    loadLocalWallet()
  }, [])
  useEffect(() => {
    if (loaded) setWallet(address) // wait for the Keystore so an in-app wallet is never briefly "disconnected"
  }, [address, loaded])
  return null
}

/** A new envelope for me opens by itself (closed, wiggling), wherever the user is in the app. */
function IncomingEnvelopes() {
  const packets = useEngine((s) => s.packets)
  const ready = useEngine((s) => s.ready)
  const seen = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (!ready) return
    if (!seen.current) {
      seen.current = new Set(Object.keys(getState().packets))
      return
    }
    for (const r of Object.values(packets)) {
      if (seen.current.has(r.packet.id)) continue
      seen.current.add(r.packet.id)
      if (r.role === 'receiver' && !r.opened && !r.pocket) router.push(`/envelope/${r.packet.id}`) // pocket payouts open on the pocket screen
    }
  }, [packets, ready])
  return null
}

export default function RootLayout() {
  useEffect(() => {
    boot().finally(() => SplashScreen.hideAsync())
  }, [])
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <AppProviders>
        <WalletBridge />
        <IncomingEnvelopes />
        <OfferSheet />
        <SheetHost />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg }, animation: 'fade_from_bottom' }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="welcome" options={{ animation: 'fade' }} />
          <Stack.Screen name="give" />
          <Stack.Screen name="receive" />
          <Stack.Screen name="backup" />
          <Stack.Screen name="nearby" />
          <Stack.Screen name="envelope/[id]" />
          <Stack.Screen name="details/[id]" options={{ presentation: 'modal' }} />
          <Stack.Screen name="give-details" options={{ presentation: 'modal' }} />
          <Stack.Screen name="sign" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
          <Stack.Screen name="settings" />
          <Stack.Screen name="mesh" />
          <Stack.Screen name="open" />
          <Stack.Screen name="to" />
          <Stack.Screen name="scan" />
          <Stack.Screen name="config" />
          <Stack.Screen name="+not-found" />
        </Stack>
        <StatusBar style="light" />
      </AppProviders>
      <PortalHost />
    </View>
  )
}
