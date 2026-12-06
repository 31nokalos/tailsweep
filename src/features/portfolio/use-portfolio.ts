import { getSeekerGenesisTokens } from '@solana-mobile/skr-genesis-token'
import { address } from '@solana/kit'
import { useQueries, useQuery } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'

import { apiGet } from '@/data/api'
import { getRpc } from '@/data/rpc'
import { useApiBase } from '@/data/settings'
import { chunk, parseSolPrice, parseTokensMulti } from '@/lib/coingecko'
import {
  type Grade,
  gradeAccount,
  type MarketStatus,
  positionValueUsd,
  isRecommendedForSweep,
  reclaimBreakdown,
  summarize,
  sweepBlocker,
  tokenChange24hPct,
} from '@/lib/grading'
import { protectionBlocker, type SgtCheck } from '@/lib/never-burn'
import { parseTokenAccounts, TOKEN_PROGRAMS } from '@/lib/token-accounts'
import type { MarketInfo, TokenAccountInfo } from '@/lib/types'
import type { Subject } from './subject'

/** CoinGecko `tokens/multi` accepts up to 30 addresses per call. */
export const CG_CHUNK = 30
/** Upper bound on lookups per wallet (12 calls) so huge spam-filled wallets stay within rate limits. */
export const MAX_LOOKUP_MINTS = 360

export interface PortfolioRow extends TokenAccountInfo {
  market: MarketInfo | null
  marketStatus: MarketStatus
  valueUsd: number | null
  change24hPct: number | null
  grade: Grade
  /** Why this account can't be swept (null = sweepable). */
  blocker: string | null
  /** Dead/dust/empty, sweepable, priced below $1 (mainnet), not an NFT/soulbound → pre-selected. */
  recommended: boolean
}

async function fetchTokenAccounts(rpcUrl: string, owner: string): Promise<TokenAccountInfo[]> {
  const rpc = getRpc(rpcUrl)
  const results = await Promise.all(
    TOKEN_PROGRAMS.map((programId) =>
      rpc
        .getTokenAccountsByOwner(
          address(owner),
          { programId: address(programId) },
          { commitment: 'confirmed', encoding: 'jsonParsed' },
        )
        .send()
        .then((r) => parseTokenAccounts(r.value as unknown as Record<string, unknown>[], programId)),
    ),
  )
  return results.flat()
}

export function tokenAccountsKey(subject: Pick<Subject, 'rpcUrl' | 'owner'>) {
  return ['token-accounts', subject.rpcUrl, subject.owner] as const
}

export function useSolPrice() {
  const apiBase = useApiBase()
  return useQuery({
    queryKey: ['sol-price', apiBase],
    queryFn: async () => parseSolPrice(await apiGet('/v1/sol')),
    staleTime: 60_000,
  })
}

export function usePortfolio(subject: Subject) {
  const apiBase = useApiBase()
  const accountsQ = useQuery({
    queryKey: tokenAccountsKey(subject),
    queryFn: () => fetchTokenAccounts(subject.rpcUrl, subject.owner),
    staleTime: 20_000,
  })
  const solBalanceQ = useQuery({
    queryKey: ['sol-balance', subject.rpcUrl, subject.owner],
    queryFn: async () =>
      (await getRpc(subject.rpcUrl).getBalance(address(subject.owner), { commitment: 'confirmed' }).send()).value,
    staleTime: 20_000,
  })
  const solPriceQ = useSolPrice()
  // Seeker Genesis Tokens: one Token-2022 mint per device, detected on-chain and never burned.
  const sgtQ = useQuery({
    queryKey: ['sgt-mints', subject.rpcUrl, subject.owner],
    queryFn: async () =>
      new Set<string>(
        (await getSeekerGenesisTokens(getRpc(subject.rpcUrl), address(subject.owner))).map((t) => String(t.mint)),
      ),
    staleTime: 10 * 60_000,
  })
  const sgtStatus: SgtCheck['status'] = sgtQ.data ? 'ok' : sgtQ.isError ? 'error' : 'pending'
  const sgtMints = sgtQ.data

  // Mints to look up: positions with a balance first (they need grading), then empty ones (for logos/names).
  const { chunks, skipped } = useMemo(() => {
    const accounts = accountsQ.data ?? []
    const funded = new Set<string>()
    const empty = new Set<string>()
    for (const a of accounts) (a.amountRaw > 0n ? funded : empty).add(a.mint)
    const ordered = [...[...funded].sort(), ...[...empty].filter((m) => !funded.has(m)).sort()]
    const lookup = ordered.slice(0, MAX_LOOKUP_MINTS)
    return { chunks: chunk(lookup, CG_CHUNK), skipped: new Set(ordered.slice(MAX_LOOKUP_MINTS)) }
  }, [accountsQ.data])

  const marketQs = useQueries({
    queries: chunks.map((mints) => ({
      queryKey: ['cg-tokens', apiBase, mints.join(',')],
      queryFn: async () => parseTokensMulti(await apiGet(`/v1/tokens?addresses=${mints.join(',')}`)),
      staleTime: 60_000,
      retry: 1,
    })),
  })

  const marketKey = marketQs.map((q) => `${q.dataUpdatedAt}:${q.status}`).join('|')
  const { rows, marketErrors, marketPending } = useMemo(() => {
    const status = new Map<string, MarketStatus>()
    const markets = new Map<string, MarketInfo>()
    let errors: unknown[] = []
    let pending = 0
    chunks.forEach((mints, i) => {
      const q = marketQs[i]
      const s: MarketStatus = q?.data ? 'ok' : q?.isError ? 'error' : 'pending'
      if (s === 'error') errors = [...errors, q.error]
      if (s === 'pending') pending++
      for (const m of mints) status.set(m, s)
      q?.data?.forEach((v, k) => markets.set(k, v))
    })
    const out: PortfolioRow[] = (accountsQ.data ?? []).map((a) => {
      const market = markets.get(a.mint) ?? null
      const marketStatus: MarketStatus = skipped.has(a.mint) ? 'error' : (status.get(a.mint) ?? 'pending')
      const grade = gradeAccount({ amountRaw: a.amountRaw, uiAmount: a.uiAmount, market, marketStatus })
      const blocker =
        sweepBlocker(a, subject.owner) ??
        protectionBlocker(a, { mints: sgtMints ?? new Set<string>(), status: sgtStatus })
      const valueUsd = a.amountRaw === 0n ? 0 : positionValueUsd(a.uiAmount, market)
      return {
        ...a,
        market,
        marketStatus,
        valueUsd,
        change24hPct: tokenChange24hPct(market),
        grade,
        blocker,
        recommended: isRecommendedForSweep(grade, valueUsd, blocker, {
          amountRaw: a.amountRaw,
          decimals: a.decimals,
          nonTransferable: a.nonTransferable,
          // Test clusters have no real value; on mainnet "no price" means unknown value.
          requirePrice: subject.clusterKind === 'mainnet',
        }),
      }
    })
    out.sort((x, y) => (y.valueUsd ?? -1) - (x.valueUsd ?? -1) || y.uiAmount - x.uiAmount)
    return { rows: out, marketErrors: errors, marketPending: pending }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountsQ.data, chunks, marketKey, skipped, subject.owner, subject.clusterKind, sgtMints, sgtStatus])

  const summary = useMemo(() => summarize(rows), [rows])
  const reclaim = useMemo(() => reclaimBreakdown(rows), [rows])

  const refetch = useCallback(async () => {
    await Promise.all([
      accountsQ.refetch(),
      solBalanceQ.refetch(),
      solPriceQ.refetch(),
      sgtQ.refetch(),
      ...marketQs.map((q) => q.refetch()),
    ])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountsQ.refetch, solBalanceQ.refetch, solPriceQ.refetch, marketKey])

  return {
    accountsQ,
    solBalanceQ,
    solPriceQ,
    rows,
    summary,
    reclaim,
    marketErrors,
    marketPending,
    skippedLookups: skipped.size,
    /** Funded accounts of mints beyond the lookup cap (graded Unchecked). */
    skippedUnchecked: rows.filter((r) => r.grade === 'unchecked' && skipped.has(r.mint)).length,
    /** This wallet's Seeker Genesis Token mints (protected), once the on-chain lookup succeeded. */
    sgtMints,
    isMarketLoading: marketPending > 0,
    refetch,
  }
}

export type Portfolio = ReturnType<typeof usePortfolio>
