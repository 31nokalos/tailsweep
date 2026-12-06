/**
 * Exit-liquidity maths. Constant-product (x·y = k) approximation for a pool whose total
 * reserve is R USD split ~50/50: selling v USD worth of the token moves the price by
 *   impact ≈ v / (R/2 + v)
 * Real pools (CLMM, bonding curves, multi-hop routes) differ, so the UI labels this an estimate.
 */
export function estimatePriceImpact(positionUsd: number, reserveUsd: number | null | undefined): number | null {
  if (!Number.isFinite(positionUsd) || positionUsd < 0) return null
  if (reserveUsd === null || reserveUsd === undefined || !Number.isFinite(reserveUsd) || reserveUsd <= 0) return null
  if (positionUsd === 0) return 0
  return positionUsd / (reserveUsd / 2 + positionUsd)
}

/** Largest position (USD) sellable while keeping impact ≤ maxImpact. Inverse of the formula above. */
export function maxSellableUsd(reserveUsd: number | null | undefined, maxImpact = 0.01): number | null {
  if (reserveUsd === null || reserveUsd === undefined || !(reserveUsd > 0)) return null
  if (!(maxImpact > 0) || maxImpact >= 1) return null
  return (maxImpact * (reserveUsd / 2)) / (1 - maxImpact)
}

/** USD you'd roughly receive when selling the whole position into the pool. */
export function estimatedProceedsUsd(positionUsd: number, reserveUsd: number | null | undefined): number | null {
  const impact = estimatePriceImpact(positionUsd, reserveUsd)
  if (impact === null) return null
  return positionUsd * (1 - impact)
}

export type ExitRating = 'easy' | 'moderate' | 'hard' | 'illiquid'

/** Traffic light: ≤1% green, ≤5% amber, <50% red, otherwise there's effectively no exit. */
export function exitRating(impact: number | null): ExitRating {
  if (impact === null) return 'illiquid'
  if (impact <= 0.01) return 'easy'
  if (impact <= 0.05) return 'moderate'
  if (impact < 0.5) return 'hard'
  return 'illiquid'
}
