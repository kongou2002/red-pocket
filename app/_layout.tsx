import { PortalHost } from '@rn-primitives/portal'
import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import 'react-native-reanimated'
import * as SplashScreen from 'expo-splash-screen'
import { useEffect } from 'react'
import { View } from 'react-native'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { AppProviders } from '@/components/app-providers'
import { boot, setWallet } from '@/lib/engine'
import { C } from '@/components/rp'

SplashScreen.preventAutoHideAsync()

function WalletBridge() {
  const { account } = useMobileWallet()
  const address = account?.address?.toBase58() ?? null
  useEffect(() => {
    setWallet(address)
  }, [address])
  return null
}

export default function RootLayout() {
  useEffect(() => {
    boot().finally(() => SplashScreen.hideAsync())
  }, [])
  return (
    <View style={{ flex: 1, backgroundColor: C.paper }}>
      <AppProviders>
        <WalletBridge />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.paper } }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="envelope/[id]" options={{ presentation: 'card' }} />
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
