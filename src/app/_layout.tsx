import '../global.css'

import { Stack } from 'expo-router/stack'

import { AppProviders } from '@/features/core/data-access/app-providers'
import { colors } from '@/ui/theme'

export default function Layout() {
  return (
    <AppProviders>
      <Stack
        screenOptions={{
          contentStyle: { backgroundColor: colors.bg },
          headerShadowVisible: false,
          headerStyle: { backgroundColor: colors.bg },
          headerTintColor: colors.text,
          headerTitleStyle: { color: colors.text, fontWeight: '700' },
          animation: 'slide_from_right',
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false, title: 'TailSweep' }} />
        <Stack.Screen name="watch/[address]" options={{ title: 'Wallet health' }} />
        <Stack.Screen name="token/[account]" options={{ title: 'Token' }} />
        <Stack.Screen name="sweep" options={{ title: 'Sweep' }} />
        <Stack.Screen name="settings" options={{ title: 'Settings' }} />
        <Stack.Screen name="analyze" options={{ title: 'Analyze any address' }} />
      </Stack>
    </AppProviders>
  )
}
