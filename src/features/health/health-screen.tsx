import Ionicons from '@expo/vector-icons/Ionicons'
import { useRouter } from 'expo-router'
import { type ReactElement, useCallback, useMemo, useState } from 'react'
import { Pressable, RefreshControl, SectionList, Text, View } from 'react-native'

import { describeError } from '@/data/api'
import type { Subject } from '@/features/portfolio/subject'
import { MAX_LOOKUP_MINTS, type PortfolioRow, usePortfolio } from '@/features/portfolio/use-portfolio'
import { formatSol, formatValue, lamportsToSol } from '@/lib/format'
import { GRADE_ORDER, type Grade, scoreLabel } from '@/lib/grading'
import { GradeBar, ScoreRing } from '@/ui/charts'
import { AppButton, Banner, Card, CoinGeckoAttribution, Skeleton, SkeletonRow } from '@/ui/primitives'
import { colors, GRADE_META } from '@/ui/theme'
import { DemoJunkCard } from '@/features/demo/demo-junk-card'
import { LowSolBanner } from '@/features/report/low-sol-banner'
import { SignReportCard } from '@/features/report/sign-report-card'
import { TokenRow } from './token-row'

interface Section {
  grade: Grade
  data: PortfolioRow[]
  count: number
  valueUsd: number
}

export function HealthScreen({ subject, topBar }: { subject: Subject; topBar?: ReactElement }) {
  const router = useRouter()
  const p = usePortfolio(subject)
  const [refreshing, setRefreshing] = useState(false)
  const [collapsed, setCollapsed] = useState<Partial<Record<Grade, boolean>>>({ empty: true })

  const sections: Section[] = useMemo(
    () =>
      GRADE_ORDER.map((grade) => {
        const data = p.rows.filter((r) => r.grade === grade)
        return {
          grade,
          data: collapsed[grade] ? [] : data,
          count: data.length,
          valueUsd: p.summary.buckets[grade].valueUsd,
        }
      }).filter((s) => s.count > 0),
    [p.rows, p.summary, collapsed],
  )

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    try {
      await p.refetch()
    } finally {
      setRefreshing(false)
    }
  }, [p])

  const openRow = useCallback(
    (row: PortfolioRow) =>
      router.push({
        pathname: '/token/[account]',
        params: { account: row.pubkey, owner: subject.owner, mode: subject.mode },
      }),
    [router, subject.owner, subject.mode],
  )

  const loading = p.accountsQ.isLoading
  // No token list (offline, RPC down): we know nothing about this wallet – never show a score or $0.
  const unknown = p.accountsQ.isError && !p.accountsQ.data
  // If market data failed for any funded token, a score would be misleading; show "—" until a retry succeeds.
  const scoreIncomplete = !p.isMarketLoading && p.marketErrors.length > 0
  const ex = p.reclaim.excluded
  const reviewCount = ex.noPrice + ex.nftOrSoulbound + ex.quoted
  const excludedParts = [
    ex.noPrice ? `${ex.noPrice} ${ex.noPrice === 1 ? 'has' : 'have'} no price data` : null,
    ex.nftOrSoulbound ? `${ex.nftOrSoulbound} look${ex.nftOrSoulbound === 1 ? 's' : ''} like NFTs / soulbound` : null,
    ex.quoted ? `${ex.quoted} still quoted at ≥ $1` : null,
    ex.blocked ? `${ex.blocked} can't be closed` : null,
  ].filter(Boolean)
  const byGrade = p.reclaim.byGrade
  const includedParts = [
    byGrade.dead ? `${byGrade.dead} dead` : null,
    byGrade.dust ? `${byGrade.dust} dust` : null,
    byGrade.empty ? `${byGrade.empty} empty` : null,
  ].filter(Boolean)
  const solPrice = p.solPriceQ.data?.usd ?? null
  const solBalance = p.solBalanceQ.data
  const reclaimSol = lamportsToSol(p.reclaim.lamports)

  const header = (
    <View className="gap-4 px-4 pb-2 pt-2">
      {topBar}
      <LowSolBanner balance={solBalance} subject={subject} />
      {p.accountsQ.isError ? (
        <Banner
          actionLabel="Retry"
          message={describeError(p.accountsQ.error)}
          onAction={() => void p.accountsQ.refetch()}
          title="Couldn't load token accounts"
          tone="danger"
        />
      ) : null}

      <Card className="gap-4">
        <View className="flex-row items-center gap-4">
          <View className="flex-1 gap-1">
            <Text className="text-dim" style={{ fontSize: 13 }}>
              Token value
            </Text>
            {unknown ? (
              <Text className="text-dim" style={{ fontSize: 32, fontWeight: '800' }} testID="value-unknown">
                —
              </Text>
            ) : loading || (p.isMarketLoading && p.summary.totalValueUsd === 0) ? (
              <Skeleton height={32} width={140} />
            ) : (
              <Text
                className="text-fg"
                numberOfLines={1}
                adjustsFontSizeToFit
                style={{ fontSize: 32, fontWeight: '800', letterSpacing: -0.5 }}
              >
                {formatValue(p.summary.totalValueUsd)}
              </Text>
            )}
            <Text className="text-dim" style={{ fontSize: 13 }}>
              {loading ? '…' : unknown ? 'Token accounts unknown' : `${p.summary.accountCount} token accounts`}
              {solBalance !== undefined ? ` · ${formatSol(solBalance, 3)}` : ''}
            </Text>
          </View>
          {loading ? (
            <Skeleton height={96} radius={48} width={96} />
          ) : (
            <ScoreRing
              label={unknown ? 'Unknown' : scoreIncomplete ? 'Needs data' : scoreLabel(p.summary.score)}
              score={unknown || scoreIncomplete ? null : p.summary.score}
            />
          )}
        </View>
        {loading ? (
          <Skeleton height={10} />
        ) : p.summary.accountCount > 0 ? (
          <GradeBar counts={p.summary.buckets} />
        ) : null}
        {!loading && !unknown && p.summary.accountCount > 0 ? <CoinGeckoAttribution compact /> : null}
      </Card>

      {!loading && p.summary.accountCount > 0 ? (
        <Card className="gap-3" style={{ borderColor: p.reclaim.count > 0 ? 'rgba(16,185,129,0.45)' : colors.border }}>
          <View className="flex-row items-center gap-3">
            <View
              className="h-11 w-11 items-center justify-center rounded-2xl"
              style={{ backgroundColor: 'rgba(16,185,129,0.14)' }}
            >
              <Ionicons
                color={colors.accentSoft}
                name={p.reclaim.count > 0 ? 'sparkles' : 'checkmark-done'}
                size={22}
              />
            </View>
            <View className="flex-1">
              <Text className="text-dim" style={{ fontSize: 13 }}>
                Reclaimable rent
              </Text>
              <Text className="text-fg" style={{ fontSize: 20, fontWeight: '800' }}>
                {formatSol(p.reclaim.lamports)}
                {solPrice !== null && p.reclaim.count > 0 ? (
                  <Text
                    className="text-dim"
                    style={{ fontSize: 14, fontWeight: '600' }}
                  >{`  ≈ ${formatValue(reclaimSol * solPrice)}`}</Text>
                ) : null}
              </Text>
              <Text className="text-faint" style={{ fontSize: 12 }} testID="reclaim-summary">
                {p.reclaim.count > 0
                  ? `from ${p.reclaim.count} pre-selected account${p.reclaim.count === 1 ? '' : 's'} (${includedParts.join(' · ')})`
                  : p.isMarketLoading
                    ? 'Still checking prices…'
                    : excludedParts.length
                      ? 'Nothing pre-selected'
                      : 'Nothing to sweep – nice and tidy'}
              </Text>
            </View>
          </View>
          {!p.isMarketLoading && excludedParts.length > 0 ? (
            <Text className="text-dim" style={{ fontSize: 12, lineHeight: 17 }} testID="reclaim-excluded">
              Not counted: {excludedParts.join(', ')}
              {reviewCount > 0
                ? ` – ${reviewCount} more account${reviewCount === 1 ? '' : 's'} (+${formatSol(p.reclaim.reviewLamports)}) you can review and include on the sweep screen.`
                : '.'}
            </Text>
          ) : null}
          {subject.mode === 'wallet' ? (
            p.reclaim.count > 0 || p.rows.some((r) => !r.blocker) ? (
              <AppButton
                disabled={p.isMarketLoading && p.reclaim.count === 0}
                icon="flame"
                onPress={() => router.push('/sweep')}
                testID="open-sweep"
              >
                {p.reclaim.count > 0 ? 'Review sweep' : 'Open sweep'}
              </AppButton>
            ) : null
          ) : (
            <Text className="text-dim" style={{ fontSize: 12, lineHeight: 17 }}>
              Read-only view. Connect this wallet with Mobile Wallet Adapter to sweep it.
            </Text>
          )}
        </Card>
      ) : null}

      {/* Kept mounted while a (new) account loads so a signing error after an account switch stays visible. */}
      {subject.mode === 'wallet' && !unknown ? <SignReportCard portfolio={p} subject={subject} /> : null}

      {p.isMarketLoading && !loading ? (
        <Banner
          message="Looking up prices, volume and liquidity for each token."
          title="Checking tokens with CoinGecko…"
          tone="info"
        />
      ) : null}
      {p.marketErrors.length > 0 ? (
        <Banner
          actionLabel="Retry"
          message={`${describeError(p.marketErrors[0])} Affected tokens are marked Unchecked and never pre-selected for sweeping.`}
          onAction={() => void p.refetch()}
          title="Some market data is missing"
          tone="warning"
        />
      ) : null}
      {p.skippedLookups > 0 ? (
        <Banner
          message={`This wallet holds more than ${MAX_LOOKUP_MINTS} different tokens. The first ${MAX_LOOKUP_MINTS} were checked with CoinGecko; ${p.skippedLookups} more weren't looked up, so their ${p.skippedUnchecked} funded account${p.skippedUnchecked === 1 ? ' is' : 's are'} listed as Unchecked (never pre-selected).`}
          title="Very long tail"
          tone="info"
        />
      ) : null}
      {subject.clusterKind !== 'mainnet' && !loading && p.summary.accountCount > 0 ? (
        <Banner
          message={`CoinGecko tracks mainnet tokens, so test tokens on ${subject.clusterLabel} show up as Dead / unknown – perfect for trying a sweep. Use “Analyze any address” for real market data.`}
          title={`You're on ${subject.clusterLabel}`}
          tone="info"
        />
      ) : null}
    </View>
  )

  return (
    <SectionList
      ListEmptyComponent={
        loading ? (
          <View>
            {Array.from({ length: 6 }, (_, i) => (
              <SkeletonRow key={i} />
            ))}
          </View>
        ) : p.accountsQ.isError ? undefined : (
          <View className="gap-4 px-4 py-6">
            <View className="items-center gap-2 px-4">
              <Ionicons color={colors.faint} name="leaf-outline" size={40} />
              <Text className="text-fg" style={{ fontSize: 16, fontWeight: '700' }}>
                No token accounts
              </Text>
              <Text className="text-center text-dim" style={{ fontSize: 13, lineHeight: 18 }}>
                This wallet has no SPL or Token-2022 accounts on {subject.clusterLabel}. Nothing to sweep.
              </Text>
            </View>
            {subject.mode === 'wallet' && subject.clusterKind !== 'mainnet' ? <DemoJunkCard subject={subject} /> : null}
          </View>
        )
      }
      ListFooterComponent={<CoinGeckoAttribution />}
      ListHeaderComponent={header}
      contentContainerStyle={{ paddingBottom: 24 }}
      initialNumToRender={14}
      keyExtractor={(r) => r.pubkey}
      refreshControl={
        <RefreshControl
          colors={[colors.accent]}
          onRefresh={onRefresh}
          progressBackgroundColor={colors.surface}
          refreshing={refreshing}
          tintColor={colors.accent}
        />
      }
      renderItem={({ item }) => <TokenRow onPress={openRow} row={item} />}
      renderSectionHeader={({ section }) => {
        const s = section as Section
        const meta = GRADE_META[s.grade]
        const isCollapsed = !!collapsed[s.grade]
        return (
          <View className="bg-base px-4 pb-1 pt-4">
            <View className="flex-row items-center gap-2">
              <View style={{ backgroundColor: meta.color, borderRadius: 4, height: 10, width: 10 }} />
              <Text className="text-fg" style={{ fontSize: 15, fontWeight: '800' }}>
                {meta.label}
              </Text>
              <Text className="text-faint" style={{ fontSize: 13, fontWeight: '700' }}>
                {s.count}
              </Text>
              <View className="flex-1" />
              {s.valueUsd > 0 ? (
                <Text className="text-dim" style={{ fontSize: 13, fontWeight: '600' }}>
                  {formatValue(s.valueUsd)}
                </Text>
              ) : null}
              <Pressable
                accessibilityRole="button"
                hitSlop={10}
                onPress={() => setCollapsed((c) => ({ ...c, [s.grade]: !c[s.grade] }))}
              >
                <Text style={{ color: colors.accentSoft, fontSize: 12, fontWeight: '700', marginLeft: 8 }}>
                  {isCollapsed ? 'Show' : 'Hide'}
                </Text>
              </Pressable>
            </View>
            <Text className="text-faint" style={{ fontSize: 12, marginLeft: 18 }}>
              {meta.description}
            </Text>
          </View>
        )
      }}
      sections={sections}
      stickySectionHeadersEnabled={false}
      style={{ backgroundColor: colors.bg, flex: 1 }}
    />
  )
}
