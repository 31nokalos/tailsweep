import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { AppIdentity } from '@wallet-ui/react-native-kit'
import { MobileWalletProvider } from '@wallet-ui/react-native-kit'
import { StatusBar } from 'expo-status-bar'
import { HeroUINativeProvider } from 'heroui-native/provider'
import type { PropsWithChildren, ReactNode } from 'react'
import { View } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { Uniwind } from 'uniwind'

import { ClusterProvider, useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { createClusterProps } from '@/features/cluster/data-access/create-cluster-props'

// TailSweep is dark-only.
Uniwind.setTheme('dark')

/**
 * Shown by the wallet during authorization. An https origin we control, so wallets can verify the app:
 * it serves /.well-known/assetlinks.json for app.tailsweep (release signing certificate) and /icon.png.
 */
export const APP_IDENTITY_URI = 'https://tailsweep-api.zuhause-server.workers.dev'
const identity: AppIdentity = { icon: 'icon.png', name: 'TailSweep', uri: APP_IDENTITY_URI }
const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } },
})
const clusterConfig = createClusterProps()

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <HeroUINativeProvider config={{ devInfo: { stylingPrinciples: false } }}>
        <QueryClientProvider client={queryClient}>
          <ClusterProvider store={clusterConfig.store}>
            <AppWalletProviders>{children}</AppWalletProviders>
          </ClusterProvider>
        </QueryClientProvider>
      </HeroUINativeProvider>
    </GestureHandlerRootView>
  )
}

function AppWalletProviders({ children }: PropsWithChildren) {
  const { cluster } = useAppCluster()

  return (
    <MobileWalletProvider cluster={cluster} identity={identity}>
      <View className="flex-1 bg-base">
        {children}
        <StatusBar style="light" />
      </View>
    </MobileWalletProvider>
  )
}
