import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MobileWalletProvider } from '@wallet-ui/react-native-web3js'
import { PropsWithChildren } from 'react'
import { AppTheme } from '@/components/app-theme'
import { rpcUrl, useEngine } from '@/lib/engine'
import { CLUSTERS } from '@/shared/tokens'

// One build, two clusters: Mainnet (release default) and Devnet (judges). The wallet session follows the switch.
const identity = { name: 'Red Pocket', uri: 'https://redpocket.app', icon: 'favicon.ico' }
const queryClient = new QueryClient()

export function AppProviders({ children }: PropsWithChildren) {
  const cluster = useEngine((s) => s.settings.cluster)
  useEngine((s) => s.settings.proxyUrl)
  return (
    <AppTheme>
      <QueryClientProvider client={queryClient}>
        <MobileWalletProvider key={cluster} chain={CLUSTERS[cluster].mwaChain} endpoint={rpcUrl(cluster)} identity={identity}>
          {children}
        </MobileWalletProvider>
      </QueryClientProvider>
    </AppTheme>
  )
}
