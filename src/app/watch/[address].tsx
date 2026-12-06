import { isAddress } from '@solana/kit'
import { Stack, useLocalSearchParams } from 'expo-router'
import { useEffect } from 'react'
import { Text, View } from 'react-native'

import { rememberAddress } from '@/data/settings'
import { HealthScreen } from '@/features/health/health-screen'
import { useWatchSubject } from '@/features/portfolio/subject'
import { shortAddress } from '@/lib/format'
import { Banner, Pill } from '@/ui/primitives'
import { colors } from '@/ui/theme'

export default function WatchRoute() {
  const { address } = useLocalSearchParams<{ address: string }>()
  const valid = typeof address === 'string' && isAddress(address)
  useEffect(() => {
    if (valid) rememberAddress(address)
  }, [address, valid])
  if (!valid) {
    return (
      <View className="flex-1 bg-base p-4">
        <Banner message="Go back and paste a base58 Solana wallet address." title="Invalid address" tone="danger" />
      </View>
    )
  }
  return <WatchScreen address={address} />
}

function WatchScreen({ address }: { address: string }) {
  const subject = useWatchSubject(address)
  return (
    <>
      <Stack.Screen options={{ title: 'Wallet health' }} />
      <HealthScreen
        subject={subject}
        topBar={
          <View className="flex-row flex-wrap items-center gap-2">
            <Pill color={colors.text} icon="eye-outline">
              {shortAddress(address, 6)}
            </Pill>
            <Pill color={colors.warning} icon="globe-outline">
              Mainnet
            </Pill>
            <Pill color="#7DD3FC" icon="lock-closed-outline">
              Read-only
            </Pill>
            <Text className="text-faint" style={{ fontSize: 11 }} />
          </View>
        }
      />
    </>
  )
}
