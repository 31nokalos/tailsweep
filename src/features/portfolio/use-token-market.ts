import { useQuery } from '@tanstack/react-query'

import { apiGet } from '@/data/api'
import { useApiBase } from '@/data/settings'
import { parseOhlcv, parsePools } from '@/lib/coingecko'

/** Top pools for a mint (CoinGecko on-chain `tokens/{mint}/pools`). */
export function useTokenPools(mint: string | undefined, enabled = true) {
  const apiBase = useApiBase()
  return useQuery({
    queryKey: ['cg-pools', apiBase, mint],
    queryFn: async () => parsePools(await apiGet(`/v1/pools/${mint}`)),
    enabled: !!mint && enabled,
    staleTime: 120_000,
    retry: (count, error) => (error as { kind?: string })?.kind !== 'not-found' && count < 1,
  })
}

/** 7 days of 4h candles for a pool, priced in `mint` (works whether the token is base or quote). */
export function usePoolOhlcv(pool: string | null | undefined, mint: string | undefined) {
  const apiBase = useApiBase()
  return useQuery({
    queryKey: ['cg-ohlcv', apiBase, pool, mint],
    queryFn: async () =>
      parseOhlcv(await apiGet(`/v1/ohlcv/${pool}?timeframe=hour&aggregate=4&limit=42&token=${mint}`)),
    enabled: !!pool && !!mint,
    staleTime: 300_000,
    retry: (count, error) => (error as { kind?: string })?.kind !== 'not-found' && count < 1,
  })
}
