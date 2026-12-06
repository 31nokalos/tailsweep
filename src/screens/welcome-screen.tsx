import Ionicons from '@expo/vector-icons/Ionicons'
import { useStore } from '@nanostores/react'
import { isAddress } from '@solana/kit'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Image, KeyboardAvoidingView, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { $recentAddresses } from '@/data/settings'
import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { useConnectWallet } from '@/features/wallet/use-connect-wallet'
import { shortAddress } from '@/lib/format'
import { AppButton, Card, CoinGeckoAttribution, type IconName, Pill } from '@/ui/primitives'
import { colors } from '@/ui/theme'

/** A public mainnet wallet with a realistic long tail (and clean token names) to try read-only mode. */
export const SAMPLE_WALLETS = [
  {
    label: 'Sample wallet',
    address: 'FYJhrFW4mBnMk8BcrpsR8sgXhDcFV2wtWoyENcZBjVq8',
    note: '87 token accounts, lots of dust',
  },
]

const FEATURES: { icon: IconName; title: string; body: string }[] = [
  {
    icon: 'pulse',
    title: 'Health score',
    body: 'Every token graded Healthy, Thin, Dust, Dead or Empty with CoinGecko on-chain data.',
  },
  { icon: 'exit-outline', title: 'Exit check', body: 'Price impact of selling your whole position into the top pool.' },
  {
    icon: 'flame',
    title: 'Sweep & reclaim',
    body: 'Burn dead tokens, close their accounts, get ~0.002 SOL rent back each.',
  },
]

export function WelcomeScreen() {
  const router = useRouter()
  const { cluster } = useAppCluster()
  const { connect, connecting } = useConnectWallet()
  const recent = useStore($recentAddresses)
  const [input, setInput] = useState('')
  const [error, setError] = useState<string | null>(null)

  function analyze(value: string) {
    const addr = value.trim()
    if (!isAddress(addr)) {
      setError('That is not a valid Solana address.')
      return
    }
    setError(null)
    router.push({ pathname: '/watch/[address]', params: { address: addr } })
  }

  return (
    <SafeAreaView edges={['top']} style={{ backgroundColor: colors.bg, flex: 1 }}>
      <KeyboardAvoidingView behavior="height" style={{ flex: 1 }}>
        <ScrollView contentContainerClassName="gap-6 px-5 pb-8 pt-2" keyboardShouldPersistTaps="handled">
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
            <Pressable
              accessibilityLabel="Settings"
              accessibilityRole="button"
              hitSlop={10}
              onPress={() => router.push('/settings')}
            >
              <Ionicons color={colors.muted} name="settings-outline" size={22} />
            </Pressable>
          </View>

          <View className="items-center gap-4 pt-4">
            <Image
              source={require('../../assets/images/logo-512.png')}
              style={{ borderRadius: 28, height: 104, width: 104 }}
            />
            <Text
              className="text-center text-fg"
              style={{ fontSize: 30, fontWeight: '800', letterSpacing: -0.5, lineHeight: 36 }}
            >
              Sweep your wallet&apos;s long tail
            </Text>
            <Text className="text-center text-dim" style={{ fontSize: 15, lineHeight: 22 }}>
              Airdrop spam, dead memecoins and dust each lock ~0.002 SOL of rent. Find them, check what you could
              actually sell, and reclaim the rest.
            </Text>
          </View>

          <View className="gap-3">
            {FEATURES.map((f) => (
              <View className="flex-row items-start gap-3" key={f.title}>
                <View
                  className="h-9 w-9 items-center justify-center rounded-xl"
                  style={{ backgroundColor: 'rgba(16,185,129,0.12)' }}
                >
                  <Ionicons color={colors.accentSoft} name={f.icon} size={18} />
                </View>
                <View className="flex-1">
                  <Text className="text-fg" style={{ fontSize: 15, fontWeight: '700' }}>
                    {f.title}
                  </Text>
                  <Text className="text-dim" style={{ fontSize: 13, lineHeight: 18 }}>
                    {f.body}
                  </Text>
                </View>
              </View>
            ))}
          </View>

          <View className="gap-2">
            <AppButton
              icon="wallet"
              loading={connecting}
              onPress={() => void connect()}
              size="lg"
              testID="connect-wallet"
            >
              Connect wallet
            </AppButton>
            <Pressable
              className="flex-row items-center justify-center gap-1.5 py-1"
              onPress={() => router.push('/settings')}
            >
              <Text className="text-faint" style={{ fontSize: 12 }}>
                Mobile Wallet Adapter · network
              </Text>
              <Pill color={cluster.id === 'solana:mainnet' ? colors.warning : colors.accentSoft} icon="globe-outline">
                {cluster.label}
              </Pill>
            </Pressable>
          </View>

          <Card className="gap-3">
            <View className="gap-1">
              <Text className="text-fg" style={{ fontSize: 16, fontWeight: '700' }}>
                Analyze any address
              </Text>
              <Text className="text-dim" style={{ fontSize: 13, lineHeight: 18 }}>
                Read-only health check of a mainnet wallet – no connection needed.
              </Text>
            </View>
            <View className="flex-row gap-2">
              <TextInput
                accessibilityLabel="Solana address"
                autoCapitalize="none"
                autoCorrect={false}
                className="flex-1 rounded-2xl border border-line bg-card2 px-4 text-fg"
                onChangeText={(t) => {
                  setInput(t)
                  setError(null)
                }}
                onSubmitEditing={() => analyze(input)}
                placeholder="Paste a Solana address"
                placeholderTextColor={colors.faint}
                returnKeyType="search"
                style={{ fontSize: 14, height: 48 }}
                testID="watch-input"
                value={input}
              />
              <AppButton disabled={!input.trim()} onPress={() => analyze(input)} variant="secondary">
                Go
              </AppButton>
            </View>
            {error ? <Text style={{ color: colors.danger, fontSize: 12 }}>{error}</Text> : null}
            <Text className="text-faint" style={{ fontSize: 12 }}>
              Try an example
            </Text>
            <View className="gap-2">
              {SAMPLE_WALLETS.map((s) => (
                <Pressable
                  accessibilityRole="button"
                  className="flex-row items-center gap-3 rounded-2xl border border-line bg-card2 px-3 py-2.5"
                  key={s.address}
                  onPress={() => analyze(s.address)}
                  testID={`sample-${s.label}`}
                >
                  <Ionicons color={colors.accentSoft} name="eye-outline" size={18} />
                  <View className="flex-1">
                    <Text className="text-fg" style={{ fontSize: 14, fontWeight: '600' }}>
                      {s.label}
                    </Text>
                    <Text className="text-faint" style={{ fontSize: 12 }}>
                      {shortAddress(s.address, 5)} · {s.note}
                    </Text>
                  </View>
                  <Ionicons color={colors.faint} name="chevron-forward" size={16} />
                </Pressable>
              ))}
              {recent
                .filter((a) => !SAMPLE_WALLETS.some((s) => s.address === a))
                .map((a) => (
                  <Pressable
                    accessibilityRole="button"
                    className="flex-row items-center gap-3 rounded-2xl border border-line px-3 py-2.5"
                    key={a}
                    onPress={() => analyze(a)}
                  >
                    <Ionicons color={colors.faint} name="time-outline" size={18} />
                    <Text className="flex-1 text-dim" style={{ fontSize: 13 }}>
                      {shortAddress(a, 8)}
                    </Text>
                    <Ionicons color={colors.faint} name="chevron-forward" size={16} />
                  </Pressable>
                ))}
            </View>
          </Card>

          <CoinGeckoAttribution />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}
