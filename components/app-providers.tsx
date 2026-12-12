import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MobileWalletProvider } from '@wallet-ui/react-native-web3js'
import { PropsWithChildren } from 'react'
import { AppTheme } from '@/components/app-theme'
import { RPC_URL } from '@/lib/engine'

// Red Pocket runs on Solana devnet only.
const identity = { name: 'Red Pocket', uri: 'https://redpocket.app', icon: 'favicon.ico' }
const queryClient = new QueryClient()

export function AppProviders({ children }: PropsWithChildren) {
  return (
    <AppTheme>
      <QueryClientProvider client={queryClient}>
        <MobileWalletProvider chain="solana:devnet" endpoint={RPC_URL} identity={identity}>
          {children}
        </MobileWalletProvider>
      </QueryClientProvider>
    </AppTheme>
  )
}
