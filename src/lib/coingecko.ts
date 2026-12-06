/**
 * Parsers for the TailSweep proxy responses. The proxy forwards CoinGecko's on-chain
 * (GeckoTerminal) API in JSON:API shape: `{ data: [...], included: [...] }`.
 */
import type { MarketInfo, OhlcvPoint, PoolInfo } from './types'

type Json = Record<string, unknown>

export function num(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : null
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null
}

/** "solana_ABC…" → "ABC…" */
export function stripNetworkPrefix(id: unknown): string | null {
  const s = str(id)
  if (!s) return null
  const i = s.indexOf('_')
  return i >= 0 ? s.slice(i + 1) : s
}

function relId(rel: unknown): string | null {
  const data = (rel as Json | undefined)?.data as Json | undefined
  return stripNetworkPrefix(data?.id)
}

export function parsePool(item: Json): PoolInfo | null {
  if (!item || item.type !== 'pool') return null
  const a = (item.attributes ?? {}) as Json
  const rel = (item.relationships ?? {}) as Json
  const address = str(a.address) ?? stripNetworkPrefix(item.id)
  if (!address) return null
  return {
    address,
    name: str(a.name) ?? 'Pool',
    dexId: relId(rel.dex),
    reserveUsd: num(a.reserve_in_usd),
    volume24hUsd: num((a.volume_usd as Json | undefined)?.h24),
    priceChange24hPct: num((a.price_change_percentage as Json | undefined)?.h24),
    baseMint: relId(rel.base_token),
    quoteMint: relId(rel.quote_token),
    baseTokenPriceUsd: num(a.base_token_price_usd),
    quoteTokenPriceUsd: num(a.quote_token_price_usd),
    createdAt: str(a.pool_created_at),
  }
}

/**
 * `/v1/tokens?addresses=…` → Map<mint, MarketInfo>. Mints CoinGecko doesn't know are simply absent.
 * A body without a `data` array is an error (rate limit, proxy error page…), NOT "nothing is listed":
 * throwing keeps every mint in the chunk Unchecked instead of grading them all Dead.
 */
export function parseTokensMulti(body: unknown): Map<string, MarketInfo> {
  const out = new Map<string, MarketInfo>()
  const root = (body ?? {}) as Json
  if (!Array.isArray(root.data)) throw new Error('Unexpected market data response from CoinGecko.')
  const data = root.data as Json[]
  const included = Array.isArray(root.included) ? (root.included as Json[]) : []
  const pools = new Map<string, PoolInfo>()
  for (const inc of included) {
    const p = parsePool(inc)
    if (p) pools.set(p.address, p)
  }
  for (const item of data) {
    const a = (item.attributes ?? {}) as Json
    const mint = str(a.address) ?? stripNetworkPrefix(item.id)
    if (!mint) continue
    const topPools = ((item.relationships as Json | undefined)?.top_pools as Json | undefined)?.data
    const topPoolAddress =
      Array.isArray(topPools) && topPools.length ? stripNetworkPrefix((topPools[0] as Json).id) : null
    out.set(mint, {
      mint,
      name: str(a.name),
      symbol: str(a.symbol),
      decimals: num(a.decimals),
      imageUrl: cleanImageUrl(a.image_url),
      priceUsd: num(a.price_usd),
      fdvUsd: num(a.fdv_usd),
      marketCapUsd: num(a.market_cap_usd),
      reserveUsd: num(a.total_reserve_in_usd),
      volume24hUsd: num((a.volume_usd as Json | undefined)?.h24),
      coingeckoCoinId: str(a.coingecko_coin_id),
      topPoolAddress,
      topPool: topPoolAddress ? (pools.get(topPoolAddress) ?? null) : null,
    })
  }
  return out
}

function cleanImageUrl(v: unknown): string | null {
  const s = str(v)
  if (!s || s === 'missing.png' || !/^https:\/\//.test(s)) return null
  return s
}

/** `/v1/pools/:mint` → pools sorted by reserve (desc). */
export function parsePools(body: unknown): PoolInfo[] {
  const data = ((body ?? {}) as Json).data
  if (!Array.isArray(data)) return []
  return (data as Json[])
    .map(parsePool)
    .filter((p): p is PoolInfo => p !== null)
    .sort((a, b) => (b.reserveUsd ?? 0) - (a.reserveUsd ?? 0))
}

/** `/v1/ohlcv/:pool` → ascending candles. CoinGecko returns `[t, o, h, l, c, v]` newest first. */
export function parseOhlcv(body: unknown): OhlcvPoint[] {
  const list = (((body ?? {}) as Json).data as Json | undefined)?.attributes as Json | undefined
  const rows = list?.ohlcv_list
  if (!Array.isArray(rows)) return []
  return (rows as unknown[])
    .filter((r): r is unknown[] => Array.isArray(r) && r.length >= 5)
    .map((r) => ({
      t: num(r[0]) ?? 0,
      o: num(r[1]) ?? 0,
      h: num(r[2]) ?? 0,
      l: num(r[3]) ?? 0,
      c: num(r[4]) ?? 0,
      v: num(r[5]) ?? 0,
    }))
    .filter((p) => p.t > 0 && p.c > 0)
    .sort((a, b) => a.t - b.t)
}

export function ohlcvStats(points: readonly OhlcvPoint[]) {
  if (points.length === 0) return null
  const first = points[0].c // same basis as the chart line (closes)
  const last = points[points.length - 1].c
  let high = -Infinity
  let low = Infinity
  for (const p of points) {
    high = Math.max(high, p.h || p.c)
    low = Math.min(low, p.l || p.c)
  }
  return { first, last, high, low, changePct: first > 0 ? ((last - first) / first) * 100 : null }
}

/** `/v1/sol` (CoinGecko simple price) → USD price. */
export function parseSolPrice(body: unknown): { usd: number | null; change24hPct: number | null } {
  const sol = ((body ?? {}) as Json).solana as Json | undefined
  return { usd: num(sol?.usd), change24hPct: num(sol?.usd_24h_change) }
}

const DEX_NAMES: Record<string, string> = {
  raydium: 'Raydium',
  'raydium-clmm': 'Raydium CLMM',
  'raydium-cp': 'Raydium CPMM',
  'raydium-launchlab': 'Raydium LaunchLab',
  orca: 'Orca',
  meteora: 'Meteora',
  'meteora-damm-v2': 'Meteora DAMM v2',
  'meteora-dbc': 'Meteora DBC',
  'pump-fun': 'Pump.fun',
  pumpswap: 'PumpSwap',
  fluxbeam: 'FluxBeam',
  lifinity: 'Lifinity',
  'lifinity-v2': 'Lifinity v2',
  phoenix: 'Phoenix',
}

const UPPER_WORDS = new Set(['dex', 'amm', 'clmm', 'cpmm', 'cp', 'dlmm', 'dbc', 'damm', 'v1', 'v2', 'v3', 'v4'])

export function dexLabel(dexId: string | null): string {
  if (!dexId) return 'DEX'
  return (
    DEX_NAMES[dexId] ??
    dexId
      .split(/[-_]/)
      .map((w) => (UPPER_WORDS.has(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
      .join(' ')
  )
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  if (size <= 0) throw new Error('chunk size must be > 0')
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

/** CoinGecko's pools endpoint returns at most this many pools per page (we fetch page 1). */
export const POOLS_PAGE_SIZE = 20

/**
 * Liquidity shown on the token page. CoinGecko's token `total_reserve_in_usd` counts only this token's side
 * of its pools, so it can be smaller than a single pool's full reserve (`reserve_in_usd`, both sides).
 * When the pool list is loaded we sum the pools' full reserves – the same basis as the "Top pools" list –
 * and say how many pools that covers; otherwise we fall back to the token figure with an honest label.
 */
export function liquiditySummary(
  pools: readonly Pick<PoolInfo, 'reserveUsd'>[] | null | undefined,
  tokenReserveUsd: number | null,
): { label: string; valueUsd: number | null } {
  const priced = (pools ?? []).filter((p) => p.reserveUsd !== null && Number.isFinite(p.reserveUsd))
  if (priced.length > 0) {
    const sum = priced.reduce((s, p) => s + (p.reserveUsd ?? 0), 0)
    const n = (pools ?? []).length
    const label =
      n >= POOLS_PAGE_SIZE ? `Liquidity (top ${n} pools)` : n === 1 ? 'Liquidity (1 pool)' : `Liquidity (${n} pools)`
    return { label, valueUsd: sum }
  }
  return { label: 'Token-side liquidity', valueUsd: tokenReserveUsd }
}
