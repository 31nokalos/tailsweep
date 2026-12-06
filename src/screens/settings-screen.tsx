import Ionicons from '@expo/vector-icons/Ionicons'
import { useQueryClient } from '@tanstack/react-query'
import type { SolanaClusterId } from '@wallet-ui/react-native-kit'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import Constants from 'expo-constants'
import * as Linking from 'expo-linking'
import { useState } from 'react'
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native'

import { DEFAULT_API_BASE, setApiBaseOverride, useApiBase } from '@/data/settings'
import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { DemoJunkCard } from '@/features/demo/demo-junk-card'
import { useWalletSubject } from '@/features/portfolio/subject'
import { useConnectWallet } from '@/features/wallet/use-connect-wallet'
import { shortAddress } from '@/lib/format'
import { THRESHOLDS } from '@/lib/grading'
import { AppButton, Card, COINGECKO_URL, CoinGeckoAttribution, Pill, SectionTitle } from '@/ui/primitives'
import { colors } from '@/ui/theme'

const CLUSTER_NOTES: Record<string, string> = {
  'solana:devnet': 'Free test SOL – safe for trying a sweep.',
  'solana:mainnet': 'Real tokens and real SOL. Sweeps are permanent.',
  'solana:localnet': 'Developer only: local test validator via adb reverse.',
}

export function SettingsScreen() {
  const { cluster, clusters, setCluster, updateClusterUrl, resetClusters } = useAppCluster()
  const { account, disconnect } = useMobileWallet()
  const { connect, connecting } = useConnectWallet()
  const queryClient = useQueryClient()
  const apiBase = useApiBase()
  const walletSubject = useWalletSubject()
  const [rpcDraft, setRpcDraft] = useState<string | null>(null)
  const [apiDraft, setApiDraft] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [apiStatus, setApiStatus] = useState<string | null>(null)

  async function testApi() {
    setApiStatus('Testing…')
    try {
      const res = await fetch(`${apiBase}/v1/sol`)
      setApiStatus(
        res.ok
          ? 'Connected – CoinGecko data is flowing'
          : res.status === 429
            ? 'Reachable, but rate-limited (429)'
            : `Error ${res.status}`,
      )
    } catch {
      setApiStatus('Unreachable')
    }
  }

  return (
    <ScrollView
      contentContainerClassName="gap-4 p-4"
      keyboardShouldPersistTaps="handled"
      style={{ backgroundColor: colors.bg }}
    >
      <Card className="gap-3">
        <SectionTitle>Wallet</SectionTitle>
        {account ? (
          <View className="gap-3">
            <View className="flex-row items-center gap-3">
              <Ionicons color={colors.accentSoft} name="wallet" size={22} />
              <View className="flex-1">
                <Text className="text-fg" style={{ fontSize: 15, fontWeight: '700' }}>
                  {account.label ?? 'Mobile wallet'}
                </Text>
                <Text className="text-dim" selectable style={{ fontSize: 12 }}>
                  {shortAddress(String(account.address), 8)}
                </Text>
              </View>
            </View>
            <AppButton
              icon="power"
              onPress={() => void disconnect().then(() => queryClient.clear())}
              testID="disconnect"
              variant="secondary"
            >
              Disconnect
            </AppButton>
          </View>
        ) : (
          <AppButton icon="wallet" loading={connecting} onPress={() => void connect()}>
            Connect wallet
          </AppButton>
        )}
      </Card>

      <Card className="gap-3">
        <SectionTitle>Network</SectionTitle>
        {clusters.map((c) => {
          const active = c.id === cluster.id
          return (
            <Pressable
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              className="flex-row items-center gap-3 rounded-2xl border px-3 py-3"
              key={c.id}
              onPress={() => {
                setRpcDraft(null)
                setMsg(null)
                setCluster(c.id as SolanaClusterId)
              }}
              style={{
                backgroundColor: active ? 'rgba(16,185,129,0.08)' : colors.surface2,
                borderColor: active ? colors.accent : colors.border,
              }}
              testID={`cluster-${c.id}`}
            >
              <Ionicons
                color={active ? colors.accent : colors.faint}
                name={active ? 'radio-button-on' : 'radio-button-off'}
                size={20}
              />
              <View className="flex-1">
                <View className="flex-row items-center gap-2">
                  <Text className="text-fg" style={{ fontSize: 15, fontWeight: '700' }}>
                    {c.label}
                  </Text>
                  {c.id === 'solana:devnet' ? <Pill color={colors.accentSoft}>default</Pill> : null}
                  {c.id === 'solana:localnet' ? <Pill color={colors.warning}>dev only</Pill> : null}
                </View>
                <Text className="text-faint" style={{ fontSize: 12 }}>
                  {CLUSTER_NOTES[c.id] ?? c.url}
                </Text>
              </View>
            </Pressable>
          )
        })}
        <Text className="text-dim" style={{ fontSize: 12 }}>
          RPC for {cluster.label}
        </Text>
        <TextInput
          autoCapitalize="none"
          autoCorrect={false}
          className="rounded-2xl border border-line bg-card2 px-4 text-fg"
          keyboardType="url"
          onChangeText={setRpcDraft}
          placeholderTextColor={colors.faint}
          style={{ fontSize: 13, height: 44 }}
          value={rpcDraft ?? cluster.url}
        />
        <View className="flex-row gap-2">
          <View className="flex-1">
            <AppButton
              disabled={rpcDraft === null || rpcDraft === cluster.url}
              onPress={() => {
                try {
                  updateClusterUrl(cluster.id as SolanaClusterId, rpcDraft ?? cluster.url)
                  setRpcDraft(null)
                  setMsg('RPC updated')
                } catch (e) {
                  setMsg(e instanceof Error ? e.message : 'Invalid URL')
                }
              }}
              size="sm"
              variant="secondary"
            >
              Save RPC
            </AppButton>
          </View>
          <View className="flex-1">
            <AppButton
              onPress={() => {
                resetClusters()
                setRpcDraft(null)
                setMsg('Networks reset to defaults')
              }}
              size="sm"
              variant="ghost"
            >
              Reset networks
            </AppButton>
          </View>
        </View>
        {msg ? (
          <Text className="text-dim" style={{ fontSize: 12 }}>
            {msg}
          </Text>
        ) : null}
        <Text className="text-faint" style={{ fontSize: 11, lineHeight: 15 }}>
          Read-only analysis always uses the Mainnet RPC, because that&apos;s where CoinGecko market data lives.
        </Text>
      </Card>

      {walletSubject && walletSubject.clusterKind !== 'mainnet' ? <DemoJunkCard subject={walletSubject} /> : null}

      <Card className="gap-3">
        <SectionTitle>Market data</SectionTitle>
        <Text className="text-dim" style={{ fontSize: 13, lineHeight: 18 }}>
          Prices, volume, liquidity, pools and charts come from the CoinGecko on-chain API through the TailSweep proxy,
          so no API key ships inside the app.
        </Text>
        <TextInput
          autoCapitalize="none"
          autoCorrect={false}
          className="rounded-2xl border border-line bg-card2 px-4 text-fg"
          keyboardType="url"
          onChangeText={setApiDraft}
          placeholder={DEFAULT_API_BASE}
          placeholderTextColor={colors.faint}
          style={{ fontSize: 13, height: 44 }}
          testID="api-base-input"
          value={apiDraft ?? apiBase}
        />
        <View className="flex-row gap-2">
          <View className="flex-1">
            <AppButton
              disabled={apiDraft === null}
              onPress={() => {
                try {
                  setApiBaseOverride(apiDraft === DEFAULT_API_BASE ? '' : (apiDraft ?? ''))
                  setApiDraft(null)
                  setApiStatus('Saved')
                } catch (e) {
                  setApiStatus(e instanceof Error ? e.message : 'Invalid URL')
                }
              }}
              size="sm"
              variant="secondary"
            >
              Save
            </AppButton>
          </View>
          <View className="flex-1">
            <AppButton onPress={() => void testApi()} size="sm" variant="secondary">
              Test
            </AppButton>
          </View>
          <View className="flex-1">
            <AppButton
              onPress={() => {
                setApiBaseOverride('')
                setApiDraft(null)
                setApiStatus('Using default')
              }}
              size="sm"
              variant="ghost"
            >
              Default
            </AppButton>
          </View>
        </View>
        {apiStatus ? (
          <Text className="text-dim" style={{ fontSize: 12 }}>
            {apiStatus}
          </Text>
        ) : null}
      </Card>

      <Card className="gap-2">
        <SectionTitle>How grades work</SectionTitle>
        <Text className="text-dim" style={{ fontSize: 13, lineHeight: 19 }}>
          Healthy: ≥ ${THRESHOLDS.healthyVolume24hUsd.toLocaleString('en-US')} 24h volume and ≥ $
          {THRESHOLDS.healthyReserveUsd.toLocaleString('en-US')} liquidity.{'\n'}Thin: priced, but below either
          threshold.{'\n'}
          Dust: position worth &lt; ${THRESHOLDS.dustUsd.toFixed(2)}.{'\n'}Dead / unknown: no CoinGecko market or zero
          24h volume.
          {'\n'}Empty: zero balance – closing returns the ~0.00204 SOL rent.
        </Text>
      </Card>

      <Card className="gap-2">
        <SectionTitle>About</SectionTitle>
        <Text className="text-fg" style={{ fontSize: 15, fontWeight: '700' }}>
          TailSweep {Constants.expoConfig?.version ?? ''}
        </Text>
        <Text className="text-dim" style={{ fontSize: 13, lineHeight: 18 }}>
          The long-tail health check for Solana Mobile. Wallet connection and signing via Mobile Wallet Adapter. Open
          source under the MIT license.
        </Text>
        <Pressable className="flex-row items-center gap-1.5 py-1" onPress={() => void Linking.openURL(COINGECKO_URL)}>
          <Text className="text-dim" style={{ fontSize: 13 }}>
            Data provided by
          </Text>
          <Text style={{ color: '#8DC63F', fontSize: 13, fontWeight: '700', textDecorationLine: 'underline' }}>
            CoinGecko
          </Text>
          <Ionicons color="#8DC63F" name="open-outline" size={13} />
        </Pressable>
      </Card>
      <CoinGeckoAttribution />
    </ScrollView>
  )
}
