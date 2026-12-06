import { address } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'

import { getRpc } from '@/data/rpc'
import { useApiBase } from '@/data/settings'
import type { Subject } from '@/features/portfolio/subject'
import { fetchSponsorStatus, sponsorAllowedOn, sponsorMatches, sponsorUsable } from '@/lib/sponsor'

/** Devnet fee sponsor for the wallet's network (never queried on mainnet). */
export function useSponsor(subject: Subject | null) {
  const apiBase = useApiBase()
  const allowed = !!subject && subject.mode === 'wallet' && sponsorAllowedOn(subject.clusterKind)
  const q = useQuery({
    enabled: allowed,
    queryFn: () => fetchSponsorStatus(apiBase),
    queryKey: ['sponsor-status', apiBase],
    retry: 1,
    staleTime: 5 * 60_000,
  })
  const status = allowed ? (q.data ?? null) : null
  const matches = !!subject && sponsorMatches(status, subject.clusterKind)
  // The sponsor's balance is read through the app's own RPC for this network.
  const balanceQ = useQuery({
    enabled: matches,
    queryFn: async () =>
      (await getRpc(subject!.rpcUrl).getBalance(address(status!.sponsor), { commitment: 'confirmed' }).send()).value,
    queryKey: ['sol-balance', subject?.rpcUrl, status?.sponsor],
    staleTime: 20_000,
  })
  const balance = matches ? (balanceQ.data ?? null) : null
  return {
    allowed,
    apiBase,
    balance,
    error: allowed ? (q.error ?? balanceQ.error) : null,
    isLoading: allowed && (q.isLoading || (matches && balanceQ.isLoading)),
    refetch: () => Promise.all([q.refetch(), balanceQ.refetch()]),
    status,
    /** Matches the wallet's network and has funds. */
    usable: !!subject && sponsorUsable(status, subject.clusterKind, balance),
    /** Exists for this network but ran dry. */
    empty: matches && balance !== null && !sponsorUsable(status, subject!.clusterKind, balance),
  }
}
