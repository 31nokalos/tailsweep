import Ionicons from '@expo/vector-icons/Ionicons'
import { useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import * as Linking from 'expo-linking'
import { useRouter } from 'expo-router'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, SectionList, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { tokenLabel } from '@/features/health/token-row'
import type { Subject } from '@/features/portfolio/subject'
import { type PortfolioRow, tokenAccountsKey, usePortfolio } from '@/features/portfolio/use-portfolio'
import { FAUCET_URL } from '@/features/report/low-sol-banner'
import { useSponsor } from '@/features/sponsor/use-sponsor'
import { executeSweep, type SweepPhase, type SweepResult } from '@/features/sweep/execute-sweep'
import { isWalletCancellation, walletErrorMessage } from '@/features/wallet/wallet-errors'
import { explorerUrl, solscanUrl } from '@/lib/explorer'
import { formatAmount, formatSol, formatValue, lamportsToSol, shortAddress } from '@/lib/format'
import { isLikelyNft } from '@/lib/grading'
import { cosignSponsoredSweep } from '@/lib/sponsor'
import { estimateSweep, type SweepTarget } from '@/lib/sweep'
import { AppButton, Banner, Card, CoinGeckoAttribution, GradeChip, SkeletonRow, TokenLogo } from '@/ui/primitives'
import { colors } from '@/ui/theme'

type Group = 'recommended' | 'review' | 'unchecked' | 'valuable' | 'blocked'
const GROUPS: { key: Group; title: string; hint: string }[] = [
  { key: 'recommended', title: 'Recommended', hint: 'Dead, dust and empty accounts – pre-selected' },
  {
    key: 'review',
    title: 'Review first',
    hint: 'Unknown value (no price, NFT, soulbound) or still quoted at $1 or more – check before burning',
  },
  { key: 'unchecked', title: 'Unchecked', hint: 'No market data yet – select only if you know it is junk' },
  { key: 'valuable', title: 'Has real liquidity', hint: 'Healthy or thin tokens – sell them instead of burning' },
  { key: 'blocked', title: "Can't be swept", hint: 'Frozen, foreign close authority, wrapped SOL…' },
]

function groupOf(r: PortfolioRow): Group {
  if (r.blocker) return 'blocked'
  if (r.recommended) return 'recommended'
  if (r.grade === 'unchecked') return 'unchecked'
  if (r.grade === 'dead' || r.grade === 'dust') return 'review'
  return 'valuable'
}

const PHASES: { key: SweepPhase; label: string }[] = [
  { key: 'preparing', label: 'Building transactions' },
  { key: 'simulating', label: 'Simulating on-chain' },
  { key: 'signing', label: 'Waiting for your wallet' },
  { key: 'sending', label: 'Sending' },
  { key: 'confirming', label: 'Confirming' },
]

export function SweepScreen({ subject, focus }: { subject: Subject; focus?: string }) {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const queryClient = useQueryClient()
  const { signTransactions } = useMobileWallet()
  const p = usePortfolio(subject)
  const sponsor = useSponsor(subject)
  // null = user hasn't touched the selection yet → use the recommended default below
  const [userSelected, setSelected] = useState<Set<string> | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [understood, setUnderstood] = useState(false)
  const [phase, setPhase] = useState<SweepPhase | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<SweepResult | null>(null)

  // Default selection once data is ready: only dead/dust/empty (never healthy, thin or unchecked).
  const defaultSelected = useMemo(() => {
    if (p.accountsQ.isLoading || p.isMarketLoading || !p.accountsQ.data) return new Set<string>()
    if (focus) {
      // Opened from a token's detail page: pre-select only that account, and only if it's recommended.
      // Anything else goes through the same "Select anyway" warning as a manual tap (effect below).
      const focusRow = p.rows.find((r) => r.pubkey === focus && !r.blocker)
      return new Set(focusRow?.recommended ? [focusRow.pubkey] : [])
    }
    return new Set(p.rows.filter((r) => r.recommended).map((r) => r.pubkey))
  }, [p.accountsQ.isLoading, p.isMarketLoading, p.accountsQ.data, p.rows, focus])
  const selected = userSelected ?? defaultSelected
  const dataReady = !p.accountsQ.isLoading && !p.isMarketLoading && !!p.accountsQ.data

  const focusPrompted = useRef(false)
  useEffect(() => {
    if (!focus || focusPrompted.current || !dataReady) return
    const row = p.rows.find((r) => r.pubkey === focus)
    if (!row || row.blocker || row.recommended) return
    focusPrompted.current = true
    confirmRiskySelection(row, () => setSelected(new Set([row.pubkey])))
  }, [focus, dataReady, p.rows])

  const sections = useMemo(
    () =>
      GROUPS.map((g) => ({ ...g, data: p.rows.filter((r) => groupOf(r) === g.key) })).filter((s) => s.data.length > 0),
    [p.rows],
  )
  const chosen = useMemo(() => p.rows.filter((r) => selected.has(r.pubkey) && !r.blocker), [p.rows, selected])
  const estimate = useMemo(() => estimateSweep(chosen), [chosen])
  const walletShort =
    p.solBalanceQ.data !== undefined && estimate.accounts > 0 && p.solBalanceQ.data < estimate.feeLamports
  // Test networks: when the wallet can't pay the fee, the TailSweep devnet sponsor pays it (never on mainnet).
  const sponsored = walletShort && sponsor.usable
  const cannotPayFee = walletShort && !sponsored
  const forfeited = chosen.reduce((s, r) => s + (r.valueUsd ?? 0), 0)
  const burnCount = chosen.filter((r) => r.amountRaw > 0n).length
  const risky = chosen.filter((r) => r.grade === 'healthy' || r.grade === 'thin' || (r.valueUsd ?? 0) >= 1)
  // Balances whose value is unknown: "Value forfeited" can't include them.
  const unknownValue = chosen.filter(
    (r) => r.amountRaw > 0n && (r.valueUsd === null || r.nonTransferable || isLikelyNft(r)) && !risky.includes(r),
  )
  const solPrice = p.solPriceQ.data?.usd ?? null

  function toggle(r: PortfolioRow) {
    if (r.blocker) return
    const next = new Set(selected)
    if (next.has(r.pubkey)) {
      next.delete(r.pubkey)
      setSelected(next)
      return
    }
    if (!r.recommended) {
      confirmRiskySelection(r, () => setSelected(new Set(selected).add(r.pubkey)))
      return
    }
    next.add(r.pubkey)
    setSelected(next)
  }

  async function run() {
    setError(null)
    setPhase('preparing')
    try {
      const targets: SweepTarget[] = chosen.map((r) => ({
        amountRaw: r.amountRaw,
        isNative: r.isNative,
        lamports: r.lamports,
        mint: r.mint,
        programAddress: r.programAddress,
        pubkey: r.pubkey,
      }))
      const labels = new Map(chosen.map((r) => [r.pubkey, tokenLabel(r).symbol]))
      const res = await executeSweep({
        label: (t) => labels.get(t.pubkey) ?? shortAddress(t.pubkey),
        clusterKind: subject.clusterKind,
        onPhase: setPhase,
        owner: subject.owner,
        protectedMints: p.sgtMints,
        rpcUrl: subject.rpcUrl,
        signTransactions: (txs) => signTransactions(txs),
        sponsor:
          sponsored && sponsor.status
            ? {
                address: sponsor.status.sponsor,
                cosign: (tx) => cosignSponsoredSweep(sponsor.apiBase, tx),
              }
            : null,
        targets,
      })
      setResult(res)
      setConfirmOpen(false)
      setSelected(new Set())
      void queryClient.invalidateQueries({ queryKey: tokenAccountsKey(subject) })
      void queryClient.invalidateQueries({ queryKey: ['sol-balance', subject.rpcUrl, subject.owner] })
    } catch (e) {
      setError(
        isWalletCancellation(e) ? 'Signing was cancelled in your wallet. Nothing was sent.' : walletErrorMessage(e),
      )
    } finally {
      setPhase(null)
    }
  }

  if (result) {
    return <SweepResultView onDone={() => router.back()} result={result} solPrice={solPrice} subject={subject} />
  }

  return (
    <View style={{ backgroundColor: colors.bg, flex: 1 }}>
      <SectionList
        ListEmptyComponent={
          p.accountsQ.isLoading ? (
            <View>
              {Array.from({ length: 5 }, (_, i) => (
                <SkeletonRow key={i} />
              ))}
            </View>
          ) : (
            <View className="items-center gap-2 p-10">
              <Ionicons color={colors.faint} name="checkmark-done-circle-outline" size={44} />
              <Text className="text-fg" style={{ fontSize: 16, fontWeight: '700' }}>
                Nothing to sweep
              </Text>
              <Text className="text-center text-dim" style={{ fontSize: 13 }}>
                This wallet has no token accounts on {subject.clusterLabel}.
              </Text>
            </View>
          )
        }
        ListFooterComponent={<CoinGeckoAttribution />}
        ListHeaderComponent={
          <View className="gap-3 px-4 pb-1 pt-2">
            {subject.clusterKind === 'mainnet' ? (
              <Banner
                message="Burning on mainnet destroys real tokens. Double-check every selection."
                title="You are on mainnet"
                tone="warning"
              />
            ) : null}
            {p.isMarketLoading ? (
              <Banner message="Waiting for CoinGecko before pre-selecting anything." title="Checking tokens…" />
            ) : null}
            {sponsored ? (
              <Banner
                message={`This wallet has ${formatSol(p.solBalanceQ.data ?? 0n)}, so the ${formatSol(estimate.feeLamports, 6)} network fee is paid by the TailSweep ${subject.clusterLabel} fee sponsor. It only pays the fee: you still sign, and every lamport of rent goes to your wallet.`}
                title={`Fees sponsored on ${subject.clusterLabel}`}
                tone="success"
              />
            ) : null}
            {cannotPayFee ? (
              <Banner
                actionLabel={subject.clusterKind === 'devnet' ? 'Get free devnet SOL at faucet.solana.com' : undefined}
                message={`Sweeping ${estimate.transactions} transaction(s) needs ${formatSol(estimate.feeLamports)} for network fees; this wallet has ${formatSol(p.solBalanceQ.data ?? 0n)}.${sponsor.empty ? ' The TailSweep devnet fee sponsor is out of test SOL right now.' : ''} The rent comes back after the sweep.`}
                onAction={subject.clusterKind === 'devnet' ? () => void Linking.openURL(FAUCET_URL) : undefined}
                title="Not enough SOL for the network fee"
                tone="warning"
              />
            ) : null}
            <View className="flex-row items-center justify-between">
              <Text className="text-dim" style={{ fontSize: 13 }}>
                {selected.size} of {p.rows.filter((r) => !r.blocker).length} selected
              </Text>
              <View className="flex-row gap-4">
                <Text
                  accessibilityRole="button"
                  onPress={() => setSelected(new Set(p.rows.filter((r) => r.recommended).map((r) => r.pubkey)))}
                  style={{ color: colors.accentSoft, fontSize: 13, fontWeight: '700' }}
                >
                  Recommended
                </Text>
                <Text
                  accessibilityRole="button"
                  onPress={() => setSelected(new Set())}
                  style={{ color: colors.muted, fontSize: 13, fontWeight: '700' }}
                >
                  Clear
                </Text>
              </View>
            </View>
          </View>
        }
        contentContainerStyle={{ paddingBottom: 190 }}
        keyExtractor={(r) => r.pubkey}
        renderItem={({ item }) => <SweepRow onToggle={toggle} row={item} selected={selected.has(item.pubkey)} />}
        renderSectionHeader={({ section }) => (
          <View className="bg-base px-4 pb-1 pt-4">
            <Text className="text-fg" style={{ fontSize: 15, fontWeight: '800' }}>
              {section.title} <Text className="text-faint">{section.data.length}</Text>
            </Text>
            <Text className="text-faint" style={{ fontSize: 12 }}>
              {section.hint}
            </Text>
          </View>
        )}
        sections={sections}
        stickySectionHeadersEnabled={false}
      />

      <View
        className="absolute bottom-0 left-0 right-0 gap-3 border-t border-line bg-card px-4 pt-3"
        style={{ paddingBottom: Math.max(insets.bottom, 12) }}
      >
        <View className="flex-row justify-between">
          <View>
            <Text className="text-dim" style={{ fontSize: 12 }}>
              You reclaim
            </Text>
            <Text className="text-fg" style={{ fontSize: 20, fontWeight: '800' }}>
              {formatSol(estimate.reclaimLamports)}
              {solPrice !== null && estimate.accounts > 0 ? (
                <Text
                  className="text-dim"
                  style={{ fontSize: 13 }}
                >{`  ≈ ${formatValue(lamportsToSol(estimate.reclaimLamports) * solPrice)}`}</Text>
              ) : null}
            </Text>
          </View>
          <View className="items-end">
            <Text className="text-dim" style={{ fontSize: 12 }}>
              Value forfeited
            </Text>
            <Text style={{ color: forfeited > 0 ? colors.warning : colors.text, fontSize: 16, fontWeight: '700' }}>
              {formatValue(forfeited)}
            </Text>
          </View>
        </View>
        <AppButton
          disabled={chosen.length === 0 || cannotPayFee}
          icon="flame"
          onPress={() => {
            setUnderstood(false)
            setError(null)
            setConfirmOpen(true)
          }}
          size="lg"
          testID="review-sweep"
        >
          {chosen.length === 0 ? 'Select accounts' : `Sweep ${chosen.length} account${chosen.length === 1 ? '' : 's'}`}
        </AppButton>
      </View>

      <Modal
        animationType="slide"
        onRequestClose={() => {
          if (!phase) setConfirmOpen(false)
        }}
        transparent
        visible={confirmOpen}
      >
        <View className="flex-1 justify-end" style={{ backgroundColor: 'rgba(0,0,0,0.6)' }}>
          <View
            className="gap-4 rounded-t-3xl border border-line bg-card px-5 pt-5"
            style={{ paddingBottom: Math.max(insets.bottom, 16) + 4 }}
          >
            {phase ? (
              <View className="gap-4 py-2">
                <Text className="text-fg" style={{ fontSize: 20, fontWeight: '800' }}>
                  Sweeping…
                </Text>
                {PHASES.map((ph, i) => {
                  const current = PHASES.findIndex((x) => x.key === phase)
                  const state = i < current ? 'done' : i === current ? 'active' : 'todo'
                  return (
                    <View className="flex-row items-center gap-3" key={ph.key}>
                      {state === 'active' ? (
                        <ActivityIndicator color={colors.accent} size="small" />
                      ) : (
                        <Ionicons
                          color={state === 'done' ? colors.accentSoft : colors.faint}
                          name={state === 'done' ? 'checkmark-circle' : 'ellipse-outline'}
                          size={20}
                        />
                      )}
                      <Text
                        style={{
                          color: state === 'todo' ? colors.faint : colors.text,
                          fontSize: 15,
                          fontWeight: state === 'active' ? '700' : '500',
                        }}
                      >
                        {ph.label}
                        {ph.key === 'signing' && state === 'active' ? ' – approve in your wallet' : ''}
                      </Text>
                    </View>
                  )
                })}
              </View>
            ) : (
              <ScrollView style={{ maxHeight: 520 }} contentContainerClassName="gap-4">
                <View className="flex-row items-center gap-3">
                  <View
                    className="h-11 w-11 items-center justify-center rounded-2xl"
                    style={{ backgroundColor: 'rgba(248,113,113,0.15)' }}
                  >
                    <Ionicons color={colors.danger} name="flame" size={22} />
                  </View>
                  <Text className="flex-1 text-fg" style={{ fontSize: 20, fontWeight: '800' }}>
                    Burn & close {chosen.length} account{chosen.length === 1 ? '' : 's'}?
                  </Text>
                </View>
                <View className="gap-2 rounded-2xl bg-card2 p-3.5">
                  <Line icon="flame-outline" text={`${burnCount} token balance${burnCount === 1 ? '' : 's'} burned`} />
                  <Line
                    icon="close-circle-outline"
                    text={`${chosen.length} account${chosen.length === 1 ? '' : 's'} closed`}
                  />
                  <Line
                    icon="arrow-down-circle-outline"
                    text={
                      sponsored
                        ? `${formatSol(estimate.reclaimLamports)} back to ${shortAddress(subject.owner)} · fee paid by the ${subject.clusterLabel} sponsor`
                        : `≈ ${formatSol(estimate.netLamports)} back to ${shortAddress(subject.owner)} (after fees)`
                    }
                  />
                  <Line
                    icon="pricetag-outline"
                    text={`Value forfeited: ${formatValue(forfeited)} at CoinGecko prices`}
                  />
                  <Line
                    icon="layers-outline"
                    text={`${estimate.transactions} transaction${estimate.transactions === 1 ? '' : 's'}, one wallet approval · ${subject.clusterLabel}`}
                  />
                </View>
                {unknownValue.length > 0 ? (
                  <Banner
                    message={`${unknownValue.map((r) => tokenLabel(r).symbol).join(', ')} ha${unknownValue.length === 1 ? 's' : 've'} no market price, so the value you burn is unknown and not counted above.`}
                    title="Unknown value"
                    tone="warning"
                  />
                ) : null}
                {risky.length > 0 ? (
                  <Banner
                    message={`${risky.map((r) => tokenLabel(r).symbol).join(', ')} still trade${risky.length === 1 ? 's' : ''} with real liquidity.`}
                    title="You selected tokens with value"
                    tone="danger"
                  />
                ) : null}
                <Banner
                  message="Burned tokens are destroyed forever. This cannot be undone."
                  title="Burning is permanent"
                  tone="danger"
                />
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: understood }}
                  className="flex-row items-center gap-3"
                  onPress={() => setUnderstood((u) => !u)}
                  testID="understand"
                >
                  <Ionicons
                    color={understood ? colors.accent : colors.muted}
                    name={understood ? 'checkbox' : 'square-outline'}
                    size={24}
                  />
                  <Text className="flex-1 text-fg" style={{ fontSize: 14 }}>
                    I understand burning is permanent
                  </Text>
                </Pressable>
                {error ? <Banner title={error} tone="warning" /> : null}
              </ScrollView>
            )}
            {!phase ? (
              <View className="flex-row gap-3">
                <View className="flex-1">
                  <AppButton onPress={() => setConfirmOpen(false)} variant="secondary">
                    Cancel
                  </AppButton>
                </View>
                <View className="flex-[1.6]">
                  <AppButton
                    disabled={!understood}
                    icon="finger-print"
                    onPress={() => void run()}
                    testID="confirm-sweep"
                    variant="danger"
                  >
                    Sign in wallet
                  </AppButton>
                </View>
              </View>
            ) : null}
          </View>
        </View>
      </Modal>
    </View>
  )
}

function Line({ icon, text }: { icon: React.ComponentProps<typeof Ionicons>['name']; text: string }) {
  return (
    <View className="flex-row items-center gap-2.5">
      <Ionicons color={colors.muted} name={icon} size={16} />
      <Text className="flex-1 text-fg" style={{ fontSize: 14 }}>
        {text}
      </Text>
    </View>
  )
}

function SweepRow({
  row,
  selected,
  onToggle,
}: {
  row: PortfolioRow
  selected: boolean
  onToggle: (r: PortfolioRow) => void
}) {
  const { symbol, name } = tokenLabel(row)
  const disabled = !!row.blocker
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected, disabled }}
      className="flex-row items-center gap-3 px-4 py-2.5"
      disabled={disabled}
      onPress={() => onToggle(row)}
      style={{ opacity: disabled ? 0.5 : 1 }}
    >
      <Ionicons
        color={selected ? colors.accent : colors.faint}
        name={disabled ? 'remove-circle-outline' : selected ? 'checkbox' : 'square-outline'}
        size={24}
      />
      <TokenLogo seed={row.mint} size={36} symbol={row.market?.symbol} uri={row.market?.imageUrl} />
      <View className="flex-1 gap-0.5">
        <View className="flex-row items-center gap-2">
          <Text className="shrink text-fg" numberOfLines={1} style={{ fontSize: 14, fontWeight: '700' }}>
            {symbol}
          </Text>
          <GradeChip compact grade={row.grade} />
        </View>
        <Text className="text-dim" numberOfLines={1} style={{ fontSize: 12 }}>
          {row.blocker ??
            (row.amountRaw === 0n
              ? `Empty · ${name}`
              : `${formatAmount(row.uiAmount)} · ${row.valueUsd === null ? 'no price' : formatValue(row.valueUsd)}`)}
        </Text>
      </View>
      <Text style={{ color: colors.accentSoft, fontSize: 12, fontWeight: '700' }}>+{formatSol(row.lamports)}</Text>
    </Pressable>
  )
}

function SweepResultView({
  result,
  subject,
  solPrice,
  onDone,
}: {
  result: SweepResult
  subject: Subject
  solPrice: number | null
  onDone: () => void
}) {
  const ok = result.batches.filter((b) => b.status === 'confirmed')
  const failed = result.batches.filter((b) => b.status === 'failed')
  const closed = ok.reduce((s, b) => s + b.targets.length, 0)
  const delta = result.balanceAfter - result.balanceBefore
  return (
    <ScrollView contentContainerClassName="gap-4 p-4" style={{ backgroundColor: colors.bg }}>
      <View className="items-center gap-2 py-4">
        <View
          className="h-20 w-20 items-center justify-center rounded-full"
          style={{ backgroundColor: failed.length && !ok.length ? 'rgba(248,113,113,0.15)' : 'rgba(16,185,129,0.15)' }}
        >
          <Ionicons
            color={failed.length && !ok.length ? colors.danger : colors.accentSoft}
            name={failed.length && !ok.length ? 'close' : 'sparkles'}
            size={40}
          />
        </View>
        <Text className="text-fg" style={{ fontSize: 24, fontWeight: '800' }} testID="sweep-result-title">
          {ok.length ? `Swept ${closed} account${closed === 1 ? '' : 's'}` : 'Sweep failed'}
        </Text>
        <Text style={{ color: delta >= 0n ? colors.accentSoft : colors.danger, fontSize: 18, fontWeight: '700' }}>
          {delta >= 0n ? '+' : '−'}
          {formatSol(delta >= 0n ? delta : -delta, 6)}
          {solPrice !== null ? (
            <Text
              className="text-dim"
              style={{ fontSize: 14 }}
            >{`  ≈ ${formatValue(lamportsToSol(delta) * solPrice)}`}</Text>
          ) : null}
        </Text>
        <Text className="text-dim" style={{ fontSize: 13 }}>
          SOL balance {formatSol(result.balanceBefore)} → {formatSol(result.balanceAfter)}
        </Text>
        {result.sponsoredBy ? (
          <Text className="text-faint" style={{ fontSize: 12 }} testID="sweep-sponsored">
            Network fees paid by the TailSweep {subject.clusterLabel} fee sponsor {shortAddress(result.sponsoredBy)}
          </Text>
        ) : null}
      </View>
      {result.skipped.length > 0 ? (
        <Banner
          message={`${result.skipped.map((s) => `${s.label}: ${s.reason}`).join('\n')}\nNothing was burned or closed for ${result.skipped.length === 1 ? 'it' : 'them'}.`}
          title={`${result.skipped.length} account${result.skipped.length === 1 ? ' was' : 's were'} skipped – the network refused to close ${result.skipped.length === 1 ? 'it' : 'them'}`}
          tone="warning"
        />
      ) : null}
      {result.batches.map((b) => (
        <Card className="gap-2" key={b.index}>
          <View className="flex-row items-center gap-2">
            <Ionicons
              color={b.status === 'confirmed' ? colors.accentSoft : colors.danger}
              name={b.status === 'confirmed' ? 'checkmark-circle' : 'alert-circle'}
              size={20}
            />
            <Text className="flex-1 text-fg" style={{ fontSize: 15, fontWeight: '700' }}>
              Transaction {b.index + 1} · {b.targets.length} account{b.targets.length === 1 ? '' : 's'}
            </Text>
          </View>
          {b.signature ? (
            <Text className="text-dim" style={{ fontFamily: 'monospace', fontSize: 12 }}>
              {shortAddress(b.signature, 10)}
            </Text>
          ) : null}
          {b.error ? <Text style={{ color: colors.danger, fontSize: 12 }}>{b.error}</Text> : null}
          {b.signature ? (
            <View className="flex-row gap-2">
              <View className="flex-1">
                <AppButton
                  icon="open-outline"
                  onPress={() =>
                    void Linking.openURL(explorerUrl(subject.clusterKind, `tx/${b.signature}`, subject.rpcUrl))
                  }
                  size="sm"
                  variant="secondary"
                >
                  Explorer
                </AppButton>
              </View>
              {subject.clusterKind !== 'localnet' ? (
                <View className="flex-1">
                  <AppButton
                    icon="open-outline"
                    onPress={() => void Linking.openURL(solscanUrl(subject.clusterKind, `tx/${b.signature}`))}
                    size="sm"
                    variant="secondary"
                  >
                    Solscan
                  </AppButton>
                </View>
              ) : null}
            </View>
          ) : null}
        </Card>
      ))}
      <AppButton icon="arrow-back" onPress={onDone} testID="sweep-done">
        Back to wallet
      </AppButton>
    </ScrollView>
  )
}

/** The one warning every non-recommended selection goes through (manual tap or "Burn & close" from detail). */
function confirmRiskySelection(r: PortfolioRow, onConfirm: () => void) {
  const { symbol } = tokenLabel(r)
  const message =
    r.grade === 'unchecked'
      ? 'TailSweep could not check this token with CoinGecko. Only burn it if you are sure it is worthless.'
      : isLikelyNft(r)
        ? `${symbol} looks like an NFT (a single unit). Burning destroys it forever – only continue if you are sure it is worthless.`
        : r.nonTransferable
          ? `${symbol} is a non-transferable (soulbound) token, e.g. a membership or device credential. Burning it cannot be undone.`
          : r.grade === 'dead' && r.valueUsd === null
            ? `CoinGecko has no price for ${symbol}, so its value is unknown – NFTs, LP tokens and new tokens look like this. Only burn it if you are sure it is worthless.`
            : r.grade === 'dead'
              ? `${symbol} had no trades in 24h, but CoinGecko still quotes your position at ${formatValue(r.valueUsd)}. Check the exit on its detail page before burning.`
              : `${symbol} has a real market${r.valueUsd ? ` – your position is worth about ${formatValue(r.valueUsd)}` : ''}. Selling it is usually better than burning it.`
  Alert.alert(`Burn ${symbol}?`, message, [
    { style: 'cancel', text: 'Keep it' },
    { onPress: onConfirm, style: 'destructive', text: 'Select anyway' },
  ])
}
