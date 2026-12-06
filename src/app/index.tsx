import Ionicons from '@expo/vector-icons/Ionicons'
import { useRouter } from 'expo-router'
import { useEffect } from 'react'
import { Image, Pressable, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { HealthScreen } from '@/features/health/health-screen'
import { type Subject, useWalletSubject } from '@/features/portfolio/subject'
import { useGetPrimarySkrDomain } from '@/features/wallet/data-access/use-get-primary-skr-domain'
import { useHasSeekerGenesisToken } from '@/features/wallet/data-access/use-has-seeker-genesis-token'
import { shortAddress } from '@/lib/format'
import { Pill } from '@/ui/primitives'
import { colors } from '@/ui/theme'
import { WelcomeScreen } from '@/screens/welcome-screen'

export default function Home() {
  const subject = useWalletSubject()
  const owner = subject?.owner
  useEffect(() => {
    if (__DEV__ && owner) console.log(`[tailsweep] connected wallet ${owner}`)
  }, [owner])
  if (!subject) return <WelcomeScreen />
  return (
    <SafeAreaView edges={['top']} style={{ backgroundColor: colors.bg, flex: 1 }}>
      <HealthScreen subject={subject} topBar={<WalletTopBar subject={subject} />} />
    </SafeAreaView>
  )
}

function WalletTopBar({ subject }: { subject: Subject }) {
  const router = useRouter()
  // .skr names and Seeker Genesis Tokens live on mainnet regardless of the selected cluster.
  const { data: skr } = useGetPrimarySkrDomain(subject.owner as never)
  const { data: isSeeker } = useHasSeekerGenesisToken(subject.owner as never)
  return (
    <View className="gap-3">
      <View className="flex-row items-center justify-between">
        <View className="flex-row items-center gap-2">
          <Image
            source={require('../../assets/images/logo-512.png')}
            style={{ borderRadius: 8, height: 28, width: 28 }}
          />
          <Text className="text-fg" style={{ fontSize: 18, fontWeight: '800' }}>
            TailSweep
          </Text>
        </View>
        <View className="flex-row items-center gap-5">
          <Pressable
            accessibilityLabel="Analyze any address"
            accessibilityRole="button"
            hitSlop={10}
            onPress={() => router.push('/analyze')}
            testID="open-analyze"
          >
            <Ionicons color={colors.muted} name="search-outline" size={22} />
          </Pressable>
          <Pressable
            accessibilityLabel="Settings"
            accessibilityRole="button"
            hitSlop={10}
            onPress={() => router.push('/settings')}
            testID="open-settings"
          >
            <Ionicons color={colors.muted} name="settings-outline" size={22} />
          </Pressable>
        </View>
      </View>
      <View className="flex-row flex-wrap items-center gap-2">
        <Pill color={colors.text} icon="wallet-outline">
          {skr ? `${skr} · ${shortAddress(subject.owner)}` : shortAddress(subject.owner, 5)}
        </Pill>
        <Pill color={subject.clusterKind === 'mainnet' ? colors.warning : colors.accentSoft} icon="globe-outline">
          {subject.clusterLabel}
        </Pill>
        {isSeeker ? (
          <Pill color="#A78BFA" icon="phone-portrait-outline">
            Seeker verified
          </Pill>
        ) : null}
      </View>
    </View>
  )
}
