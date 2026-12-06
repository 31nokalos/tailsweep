import { useLocalSearchParams } from 'expo-router'
import { View } from 'react-native'

import { useWalletSubject } from '@/features/portfolio/subject'
import { useConnectWallet } from '@/features/wallet/use-connect-wallet'
import { AppButton, Banner } from '@/ui/primitives'
import { SweepScreen } from '@/screens/sweep-screen'

export default function SweepRoute() {
  const { focus } = useLocalSearchParams<{ focus?: string }>()
  const subject = useWalletSubject()
  const { connect, connecting } = useConnectWallet()
  if (!subject) {
    return (
      <View className="flex-1 gap-4 bg-base p-4">
        <Banner
          message="Sweeping needs your wallet's signature via Mobile Wallet Adapter."
          title="Connect a wallet first"
          tone="info"
        />
        <AppButton icon="wallet" loading={connecting} onPress={() => void connect()}>
          Connect wallet
        </AppButton>
      </View>
    )
  }
  return <SweepScreen focus={focus} subject={subject} />
}
