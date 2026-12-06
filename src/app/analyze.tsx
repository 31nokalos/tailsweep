import { KeyboardAvoidingView, ScrollView, Text } from 'react-native'

import { AnalyzeCard } from '@/screens/welcome-screen'
import { CoinGeckoAttribution } from '@/ui/primitives'
import { colors } from '@/ui/theme'

/** "Analyze any address" while a wallet is connected – no need to disconnect. */
export default function AnalyzeRoute() {
  return (
    <KeyboardAvoidingView behavior="height" style={{ backgroundColor: colors.bg, flex: 1 }}>
      <ScrollView contentContainerClassName="gap-4 px-4 pb-8 pt-2" keyboardShouldPersistTaps="handled">
        <Text className="text-dim" style={{ fontSize: 13, lineHeight: 18 }}>
          Check any mainnet wallet read-only with CoinGecko market data. Your connected wallet stays connected.
        </Text>
        <AnalyzeCard />
        <CoinGeckoAttribution />
      </ScrollView>
    </KeyboardAvoidingView>
  )
}
