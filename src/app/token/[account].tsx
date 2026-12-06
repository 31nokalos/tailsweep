import { useLocalSearchParams } from 'expo-router'
import { View } from 'react-native'

import { useWalletSubject, useWatchSubject } from '@/features/portfolio/subject'
import { Banner } from '@/ui/primitives'
import { TokenDetailScreen } from '@/screens/token-detail-screen'

export default function TokenRoute() {
  const { account, owner, mode } = useLocalSearchParams<{ account: string; owner: string; mode: 'wallet' | 'watch' }>()
  const walletSubject = useWalletSubject()
  const watchSubject = useWatchSubject(owner ?? '')
  const subject = mode === 'watch' ? watchSubject : walletSubject
  if (!subject || !account) {
    return (
      <View className="flex-1 bg-base p-4">
        <Banner message="Reconnect your wallet and try again." title="Wallet not connected" tone="warning" />
      </View>
    )
  }
  return <TokenDetailScreen accountPubkey={account} subject={subject} />
}
