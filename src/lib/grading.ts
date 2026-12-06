import type { MarketInfo, TokenAccountInfo } from './types'

export type Grade = 'healthy' | 'thin' | 'dust' | 'dead' | 'empty' | 'unchecked'

/** Thresholds from the TailSweep spec. Exported so the UI can explain them. */
export const THRESHOLDS = {
  /** Healthy needs at least this much 24h volume (USD)… */
  healthyVolume24hUsd: 10_000,
  /** …and at least this much liquidity (total reserve, USD). */
  healthyReserveUsd: 50_000,
  /** Positions worth less than this are dust. */
  dustUsd: 0.5,
} as const

export const GRADE_ORDER: Grade[] = ['healthy', 'thin', 'dust', 'dead', 'unchecked', 'empty']

/**
 * `ok`: CoinGecko answered for this mint (data may still be absent = not listed).
 * `pending` / `error`: we don't know yet – never treat as dead.
 */
export type MarketStatus = 'ok' | 'pending' | 'error'

export function positionValueUsd(uiAmount: number, market: MarketInfo | null | undefined): number | null {
  if (!market || market.priceUsd === null || !Number.isFinite(market.priceUsd)) return null
  return uiAmount * market.priceUsd
}

export function gradeAccount(input: {
  amountRaw: bigint
  uiAmount: number
  market: MarketInfo | null | undefined
  marketStatus: MarketStatus
}): Grade {
  const { amountRaw, uiAmount, market, marketStatus } = input
  if (amountRaw === 0n) return 'empty'
  if (marketStatus !== 'ok') return 'unchecked'
  if (!market || market.priceUsd === null || !(market.priceUsd > 0)) return 'dead'
  const volume = market.volume24hUsd ?? 0
  if (!(volume > 0)) return 'dead'
  const value = positionValueUsd(uiAmount, market) ?? 0
  if (value < THRESHOLDS.dustUsd) return 'dust'
  const reserve = market.reserveUsd ?? 0
  if (volume >= THRESHOLDS.healthyVolume24hUsd && reserve >= THRESHOLDS.healthyReserveUsd) return 'healthy'
  return 'thin'
}

/** Grades the sweep screen pre-selects. Healthy / thin / unchecked are never pre-selected. */
export const PRESELECT_GRADES: ReadonlySet<Grade> = new Set(['dead', 'dust', 'empty'])

/**
 * A "dead" token (zero 24h volume) can still carry a quoted paper value from a stale pool.
 * Anything quoted at ≥ $1 is never pre-selected – the user has to look at it and opt in.
 */
export const PRESELECT_MAX_PAPER_USD = 1

/** Facts about the balance that decide whether a "dead"/"dust" grade is safe to pre-select. */
export interface PreselectFacts {
  amountRaw: bigint
  decimals: number
  /** Token-2022 non-transferable (soulbound) account, e.g. the Seeker Genesis Token. */
  nonTransferable: boolean
  /**
   * Mainnet: a balance without a market price has *unknown* value, not zero value (NFTs, LP tokens,
   * staking receipts, the user's own mints, tokens CoinGecko hasn't indexed) → never pre-select.
   * Test clusters have no real value, so unpriced test tokens may still be pre-selected there.
   */
  requirePrice: boolean
}

/** 1 unit with 0 decimals: an NFT (or edition). Never burned by default. */
export function isLikelyNft(f: Pick<PreselectFacts, 'amountRaw' | 'decimals'>): boolean {
  return f.decimals === 0 && f.amountRaw === 1n
}

export function isRecommendedForSweep(
  grade: Grade,
  valueUsd: number | null,
  blocker: string | null,
  facts: PreselectFacts,
): boolean {
  if (blocker !== null || !PRESELECT_GRADES.has(grade)) return false
  // Empty accounts: close only, nothing is burned.
  if (facts.amountRaw === 0n) return true
  if (isLikelyNft(facts) || facts.nonTransferable) return false
  if (valueUsd === null || !Number.isFinite(valueUsd)) return !facts.requirePrice
  return valueUsd < PRESELECT_MAX_PAPER_USD
}

/**
 * Whether the account can be burned + closed by its owner, and why not otherwise.
 * Pure check on parsed account state (no RPC).
 */
export function sweepBlocker(account: TokenAccountInfo, owner: string): string | null {
  if (account.owner !== owner) return 'Not owned by this wallet'
  if (account.state === 'frozen') return 'Account is frozen by the token issuer'
  if (account.state !== 'initialized') return 'Account is not initialized'
  if (account.isNative && account.amountRaw > 0n) return 'Wrapped SOL – unwrap it in your wallet instead'
  if (account.closeAuthority && account.closeAuthority !== owner) return 'Another address holds the close authority'
  if (account.withheldAmount > 0n) return 'Withheld transfer fees must be harvested first'
  return null
}

export interface GradeBucket {
  grade: Grade
  count: number
  valueUsd: number
}

export interface HealthSummary {
  totalValueUsd: number
  accountCount: number
  buckets: Record<Grade, GradeBucket>
  /** 0–100 */
  score: number
}

/**
 * Health score 0–100.
 *  60% — share of token accounts that are *not* clutter (dead, dust, empty)
 *  40% — share of the portfolio's USD value sitting in healthy (liquid) positions
 * A wallet with no token accounts scores 100. Unchecked accounts are ignored until checked.
 */
export function healthScore(rows: readonly { grade: Grade; valueUsd: number | null }[]): number {
  const considered = rows.filter((r) => r.grade !== 'unchecked')
  if (considered.length === 0) return 100
  const clutter = considered.filter((r) => r.grade === 'dead' || r.grade === 'dust' || r.grade === 'empty').length
  const tidyShare = 1 - clutter / considered.length
  const totalValue = considered.reduce((s, r) => s + (r.valueUsd ?? 0), 0)
  const healthyValue = considered.filter((r) => r.grade === 'healthy').reduce((s, r) => s + (r.valueUsd ?? 0), 0)
  // Without any USD value there is nothing liquid to reward; fall back to tidiness alone.
  const liquidShare = totalValue > 0 ? healthyValue / totalValue : tidyShare
  const score = 100 * (0.6 * tidyShare + 0.4 * liquidShare)
  return Math.max(0, Math.min(100, Math.round(score)))
}

export function scoreLabel(score: number): string {
  if (score >= 85) return 'Excellent'
  if (score >= 65) return 'Good'
  if (score >= 40) return 'Cluttered'
  return 'Messy'
}

export function summarize(rows: readonly { grade: Grade; valueUsd: number | null }[]): HealthSummary {
  const buckets = Object.fromEntries(GRADE_ORDER.map((g) => [g, { grade: g, count: 0, valueUsd: 0 }])) as Record<
    Grade,
    GradeBucket
  >
  let total = 0
  for (const r of rows) {
    buckets[r.grade].count += 1
    buckets[r.grade].valueUsd += r.valueUsd ?? 0
    total += r.valueUsd ?? 0
  }
  return { totalValueUsd: total, accountCount: rows.length, buckets, score: healthScore(rows) }
}

/** Approximate 24h change for a token from its top pool (pool change is quoted for the base token). */
export function tokenChange24hPct(market: MarketInfo | null | undefined): number | null {
  const pool = market?.topPool
  if (!pool || pool.priceChange24hPct === null) return null
  if (pool.baseMint === market.mint) return pool.priceChange24hPct
  if (pool.quoteMint === market.mint) {
    // If base moved +x% against quote, quote moved 1/(1+x) - 1 against base (in pool terms).
    const x = pool.priceChange24hPct / 100
    if (x <= -1) return null
    return (1 / (1 + x) - 1) * 100
  }
  return null
}

/** One-line, human explanation of why a token got its grade. */
export function explainGrade(grade: Grade, market: MarketInfo | null | undefined, valueUsd: number | null): string {
  const usd = (v: number) => `$${v >= 1000 ? Math.round(v).toLocaleString('en-US') : v.toFixed(2)}`
  switch (grade) {
    case 'empty':
      return 'Zero balance. Closing the account simply returns its rent deposit.'
    case 'unchecked':
      return 'Market data could not be loaded yet, so this token is never auto-selected.'
    case 'dead':
      if (!market) return 'CoinGecko has no on-chain market for this token.'
      if (!(market.priceUsd && market.priceUsd > 0)) return 'CoinGecko lists the token but has no price for it.'
      return 'No trading volume in the last 24 hours.'
    case 'dust':
      return `Your position is worth ${usd(valueUsd ?? 0)} – below the ${usd(THRESHOLDS.dustUsd)} dust line.`
    case 'thin': {
      const reasons: string[] = []
      if ((market?.volume24hUsd ?? 0) < THRESHOLDS.healthyVolume24hUsd)
        reasons.push(`24h volume ${usd(market?.volume24hUsd ?? 0)} < $10k`)
      if ((market?.reserveUsd ?? 0) < THRESHOLDS.healthyReserveUsd)
        reasons.push(`liquidity ${usd(market?.reserveUsd ?? 0)} < $50k`)
      return `Priced, but thin: ${reasons.join(' and ')}.`
    }
    case 'healthy':
      return 'Liquid: at least $10k traded in 24h and $50k of pool liquidity.'
  }
}

export interface ReclaimRow {
  grade: Grade
  recommended: boolean
  blocker: string | null
  valueUsd: number | null
  amountRaw: bigint
  decimals: number
  nonTransferable: boolean
  lamports: bigint
}

export interface ReclaimBreakdown {
  /** Pre-selected (counted in "Reclaimable rent"). */
  count: number
  lamports: bigint
  byGrade: { dead: number; dust: number; empty: number }
  /** Dead/dust/empty accounts that are NOT pre-selected, by reason. Sums with `count` to dead+dust+empty. */
  excluded: { noPrice: number; nftOrSoulbound: number; quoted: number; blocked: number }
  /** Rent those excluded (but sweepable) accounts would return if the user opts in after review. */
  reviewLamports: bigint
}

/** Explains the "Reclaimable rent" number against the Dead / Dust / Empty counts. */
export function reclaimBreakdown(rows: readonly ReclaimRow[]): ReclaimBreakdown {
  const out: ReclaimBreakdown = {
    byGrade: { dead: 0, dust: 0, empty: 0 },
    count: 0,
    excluded: { blocked: 0, nftOrSoulbound: 0, noPrice: 0, quoted: 0 },
    lamports: 0n,
    reviewLamports: 0n,
  }
  for (const r of rows) {
    if (r.grade !== 'dead' && r.grade !== 'dust' && r.grade !== 'empty') continue
    if (r.recommended) {
      out.count++
      out.lamports += r.lamports
      out.byGrade[r.grade]++
      continue
    }
    if (r.blocker) {
      out.excluded.blocked++
      continue
    }
    out.reviewLamports += r.lamports
    if (isLikelyNft(r) || r.nonTransferable) out.excluded.nftOrSoulbound++
    else if (r.valueUsd === null || !Number.isFinite(r.valueUsd)) out.excluded.noPrice++
    else out.excluded.quoted++
  }
  return out
}
