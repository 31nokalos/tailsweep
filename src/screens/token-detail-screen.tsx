import Ionicons from '@expo/vector-icons/Ionicons'
import * as Linking from 'expo-linking'
import { Stack, useRouter } from 'expo-router'
import { useMemo } from 'react'
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'

import { describeError } from '@/data/api'
import { tokenLabel } from '@/features/health/token-row'
import type { Subject } from '@/features/portfolio/subject'
import { usePortfolio } from '@/features/portfolio/use-portfolio'
import { usePoolOhlcv, useTokenPools } from '@/features/portfolio/use-token-market'
import { dexLabel, liquiditySummary, ohlcvStats } from '@/lib/coingecko'
import { explorerUrl } from '@/lib/explorer'
import { formatAmount, formatPct, formatSol, formatUsd, formatValue, shortAddress } from '@/lib/format'
import { explainGrade } from '@/lib/grading'
import { estimatedProceedsUsd, estimatePriceImpact, exitRating, maxSellableUsd } from '@/lib/price-impact'
import { ImpactGauge, PriceChart } from '@/ui/charts'
import {
  AppButton,
  Banner,
  Card,
  ChangeText,
  CoinGeckoAttribution,
  GradeChip,
  Pill,
  SectionTitle,
  Skeleton,
  Stat,
  TokenLogo,
} from '@/ui/primitives'
import { colors, EXIT_META, GRADE_META } from '@/ui/theme'

export function TokenDetailScreen({ subject, accountPubkey }: { subject: Subject; accountPubkey: string }) {
  const router = useRouter()
  const p = usePortfolio(subject)
  const row = p.rows.find((r) => r.pubkey === accountPubkey)
  const hasMarket = !!row?.market
  const pools = useTokenPools(row?.mint, hasMarket)
  const topPool = pools.data?.[0] ?? row?.market?.topPool ?? null
  const ohlcv = usePoolOhlcv(topPool?.address ?? row?.market?.topPoolAddress, row?.mint)
  const stats = useMemo(() => (ohlcv.data ? ohlcvStats(ohlcv.data) : null), [ohlcv.data])

  if (!row) {
    return (
      <View className="flex-1 gap-4 bg-base p-4">
        {p.accountsQ.isLoading || p.isMarketLoading ? (
          <>
            <Skeleton height={56} radius={28} width={56} />
            <Skeleton height={120} radius={24} />
            <Skeleton height={200} radius={24} />
          </>
        ) : (
          <Banner
            actionLabel="Refresh"
            message="It may have been swept or closed – or it's newer than the loaded list."
            onAction={() => void p.refetch()}
            title="Token account not found"
            tone="warning"
          />
        )}
      </View>
    )
  }

  const { symbol, name, verified } = tokenLabel(row)
  const market = row.market
  const reserve = topPool?.reserveUsd ?? null
  const position = row.valueUsd ?? 0
  const impact = row.amountRaw > 0n && market ? estimatePriceImpact(position, reserve) : null
  const rating = exitRating(impact)
  const exitMeta = EXIT_META[rating]
  const sellable = maxSellableUsd(reserve, 0.01)
  const proceeds = estimatedProceedsUsd(position, reserve)
  const gradeMeta = GRADE_META[row.grade]
  const liquidity = liquiditySummary(pools.data, market?.reserveUsd ?? null)

  return (
    <>
      <Stack.Screen options={{ title: symbol }} />
      <ScrollView
        contentContainerClassName="gap-4 px-4 pb-6 pt-2"
        refreshControl={
          <RefreshControl
            colors={[colors.accent]}
            onRefresh={() => void Promise.all([p.refetch(), pools.refetch(), ohlcv.refetch()])}
            progressBackgroundColor={colors.surface}
            refreshing={false}
            tintColor={colors.accent}
          />
        }
        style={{ backgroundColor: colors.bg }}
      >
        <View className="flex-row items-center gap-3">
          <TokenLogo seed={row.mint} size={56} symbol={market?.symbol} uri={market?.imageUrl} />
          <View className="flex-1 gap-1">
            <Text className="text-fg" numberOfLines={1} style={{ fontSize: 24, fontWeight: '800' }}>
              {symbol}
            </Text>
            <Text className="text-dim" numberOfLines={1} style={{ fontSize: 14 }}>
              {name}
            </Text>
            {!verified ? (
              <Text className="text-faint" style={{ fontSize: 11 }}>
                Unverified name · not listed as a coin on CoinGecko
              </Text>
            ) : null}
          </View>
          <View className="items-end gap-1.5">
            <GradeChip grade={row.grade} />
            <Pill color={colors.muted}>{row.program === 'token-2022' ? 'Token-2022' : 'SPL Token'}</Pill>
          </View>
        </View>

        <View className="flex-row gap-2 rounded-2xl p-3" style={{ backgroundColor: `${gradeMeta.color}14` }}>
          <Ionicons color={gradeMeta.color} name="information-circle" size={18} />
          <Text className="flex-1 text-dim" style={{ fontSize: 13, lineHeight: 18 }}>
            {explainGrade(row.grade, market, row.valueUsd)}
          </Text>
        </View>

        <Card className="gap-4">
          <View className="flex-row gap-3">
            <Stat label="Your balance" sub={symbol} value={formatAmount(row.uiAmount)} />
            <Stat label="Value" value={row.amountRaw === 0n ? '$0' : formatValue(row.valueUsd)} />
          </View>
          <View className="flex-row gap-3">
            <Stat label="Price" value={formatUsd(market?.priceUsd)} />
            <View className="flex-1 gap-1">
              <Text className="text-dim" style={{ fontSize: 12 }}>
                24h change
              </Text>
              <ChangeText pct={row.change24hPct} size={17} />
            </View>
          </View>
        </Card>

        {market ? (
          <Card className="gap-3">
            <SectionTitle
              right={
                stats?.changePct !== undefined && stats?.changePct !== null ? (
                  <ChangeText pct={stats.changePct} size={13} />
                ) : null
              }
            >
              7-day price
            </SectionTitle>
            {ohlcv.isLoading ? (
              <Skeleton height={180} radius={12} />
            ) : ohlcv.data && ohlcv.data.length > 1 ? (
              <PriceChart
                points={ohlcv.data}
                up={stats?.changePct === null || stats?.changePct === undefined ? undefined : stats.changePct >= 0}
              />
            ) : (
              <View className="items-center justify-center gap-1" style={{ height: 120 }}>
                <Ionicons color={colors.faint} name="analytics-outline" size={28} />
                <Text className="text-faint" style={{ fontSize: 13 }}>
                  {ohlcv.isError ? describeError(ohlcv.error) : 'Not enough trading history for a chart'}
                </Text>
              </View>
            )}
            {topPool ? (
              <Text className="text-faint" style={{ fontSize: 11 }}>
                Top pool {topPool.name} · {dexLabel(topPool.dexId)} · 4h candles
              </Text>
            ) : null}
            <CoinGeckoAttribution compact />
          </Card>
        ) : null}

        <Card className="gap-3" style={{ borderColor: `${exitMeta.color}55` }}>
          <SectionTitle>Exit check</SectionTitle>
          {row.amountRaw === 0n ? (
            <Text className="text-dim" style={{ fontSize: 14 }}>
              Nothing to sell – this account is empty.
            </Text>
          ) : !market || reserve === null ? (
            <View className="gap-2">
              <Text style={{ color: exitMeta.color, fontSize: 20, fontWeight: '800' }}>No market to sell into</Text>
              <Text className="text-dim" style={{ fontSize: 13, lineHeight: 18 }}>
                CoinGecko has no liquidity pool for this token. A position you can&apos;t sell is only worth its rent –
                the ~{formatSol(row.lamports)} you get back by closing the account.
              </Text>
            </View>
          ) : (
            <View className="gap-3">
              <View className="flex-row items-end justify-between">
                <View>
                  <Text className="text-dim" style={{ fontSize: 12 }}>
                    Price impact to sell everything
                  </Text>
                  <Text style={{ color: exitMeta.color, fontSize: 30, fontWeight: '800' }}>
                    {impact === null ? '—' : impact < 0.0001 ? '<0.01%' : formatPct(impact * 100)}
                  </Text>
                </View>
                <Pill
                  color={exitMeta.color}
                  icon={
                    rating === 'easy' ? 'checkmark-circle' : rating === 'illiquid' ? 'close-circle' : 'alert-circle'
                  }
                >
                  {exitMeta.label}
                </Pill>
              </View>
              <ImpactGauge impact={impact} />
              <Text className="text-dim" style={{ fontSize: 13, lineHeight: 18 }}>
                {exitMeta.blurb}
              </Text>
              <View className="gap-1.5 rounded-2xl bg-card2 p-3">
                <KV k="Your position" v={formatValue(position)} />
                <KV
                  k={`Top pool liquidity (${dexLabel(topPool?.dexId ?? null)})`}
                  v={formatUsd(reserve, { compact: true })}
                />
                <KV k="Est. proceeds if sold at once" v={formatValue(proceeds)} />
                <KV k="Sellable at ≤ 1% impact" v={formatUsd(sellable, { compact: true })} />
              </View>
              <Text className="text-faint" style={{ fontSize: 11, lineHeight: 15 }}>
                Constant-product estimate: impact ≈ v / (R/2 + v), v = position, R = pool reserve. Concentrated
                liquidity and aggregator routes can do better or worse.
              </Text>
            </View>
          )}
        </Card>

        {market ? (
          <Card className="gap-4">
            <SectionTitle>Market · CoinGecko on-chain</SectionTitle>
            <View className="flex-row gap-3">
              <Stat
                label="Market cap"
                sub={market.marketCapUsd ? undefined : 'not reported'}
                value={formatUsd(market.marketCapUsd, { compact: true })}
              />
              <Stat label="FDV" value={formatUsd(market.fdvUsd, { compact: true })} />
            </View>
            <View className="flex-row gap-3">
              <Stat label="24h volume" value={formatUsd(market.volume24hUsd, { compact: true })} />
              <Stat label={liquidity.label} value={formatUsd(liquidity.valueUsd, { compact: true })} />
            </View>
            <CoinGeckoAttribution compact />
          </Card>
        ) : null}

        {market ? (
          <Card className="gap-2 px-0 pb-1">
            <View className="px-4">
              <SectionTitle>Top pools</SectionTitle>
            </View>
            {pools.isLoading ? (
              <View className="gap-2 px-4 py-2">
                <Skeleton height={36} />
                <Skeleton height={36} />
              </View>
            ) : pools.data && pools.data.length > 0 ? (
              pools.data.slice(0, 5).map((pool) => (
                <Pressable
                  className="flex-row items-center gap-3 px-4 py-2.5"
                  key={pool.address}
                  onPress={() => void Linking.openURL(explorerUrl('mainnet', `address/${pool.address}`))}
                >
                  <View className="h-8 w-8 items-center justify-center rounded-xl bg-card2">
                    <Ionicons color={colors.accentSoft} name="swap-horizontal" size={16} />
                  </View>
                  <View className="flex-1">
                    <Text className="text-fg" numberOfLines={1} style={{ fontSize: 14, fontWeight: '600' }}>
                      {pool.name}
                    </Text>
                    <Text className="text-faint" style={{ fontSize: 12 }}>
                      {dexLabel(pool.dexId)}
                    </Text>
                  </View>
                  <View className="items-end">
                    <Text className="text-fg" style={{ fontSize: 13, fontWeight: '600' }}>
                      {formatUsd(pool.reserveUsd, { compact: true })}
                    </Text>
                    <Text className="text-faint" style={{ fontSize: 11 }}>
                      vol {formatUsd(pool.volume24hUsd, { compact: true })}
                    </Text>
                  </View>
                </Pressable>
              ))
            ) : (
              <Text className="px-4 py-2 text-faint" style={{ fontSize: 13 }}>
                {pools.isError ? describeError(pools.error) : 'No pools found.'}
              </Text>
            )}
          </Card>
        ) : null}

        <Card className="gap-3">
          <SectionTitle>Token account</SectionTitle>
          <View className="gap-1.5">
            <KV k="Account" v={shortAddress(row.pubkey, 6)} />
            <KV k="Mint" v={shortAddress(row.mint, 6)} />
            <KV k="Rent deposit" v={formatSol(row.lamports)} />
            <KV k="State" v={row.state} />
          </View>
          <View className="flex-row gap-2">
            <View className="flex-1">
              <AppButton
                icon="open-outline"
                onPress={() =>
                  void Linking.openURL(explorerUrl(subject.clusterKind, `address/${row.pubkey}`, subject.rpcUrl))
                }
                size="sm"
                variant="secondary"
              >
                Account
              </AppButton>
            </View>
            <View className="flex-1">
              <AppButton
                icon="open-outline"
                onPress={() =>
                  void Linking.openURL(explorerUrl(subject.clusterKind, `address/${row.mint}`, subject.rpcUrl))
                }
                size="sm"
                variant="secondary"
              >
                Mint
              </AppButton>
            </View>
          </View>
          {subject.mode === 'wallet' ? (
            row.blocker ? (
              <Banner message={row.blocker} title="Can't be swept" tone="warning" />
            ) : (
              <AppButton
                icon="flame"
                onPress={() => router.push({ pathname: '/sweep', params: { focus: row.pubkey } })}
                variant={row.recommended ? 'primary' : 'secondary'}
              >
                {row.amountRaw === 0n ? 'Close this account' : 'Burn & close this account'}
              </AppButton>
            )
          ) : null}
        </Card>

        <CoinGeckoAttribution />
      </ScrollView>
    </>
  )
}

function KV({ k, v }: { k: string; v: string }) {
  return (
    <View className="flex-row items-center justify-between gap-3">
      <Text className="shrink text-dim" numberOfLines={1} style={{ fontSize: 13 }}>
        {k}
      </Text>
      <Text className="text-fg" style={{ fontSize: 13, fontWeight: '600' }}>
        {v}
      </Text>
    </View>
  )
}
