import { estimatedProceedsUsd, estimatePriceImpact, exitRating, maxSellableUsd } from '../price-impact'

describe('estimatePriceImpact (constant product, v/(R/2+v))', () => {
  it('matches the formula', () => {
    // R = 100k → half = 50k; v = 50k → 50k / 100k = 50%
    expect(estimatePriceImpact(50_000, 100_000)).toBeCloseTo(0.5)
    expect(estimatePriceImpact(1_000, 100_000)).toBeCloseTo(1_000 / 51_000)
  })
  it('zero position → zero impact', () => expect(estimatePriceImpact(0, 1000)).toBe(0))
  it('no reserve → unknown', () => {
    expect(estimatePriceImpact(10, 0)).toBeNull()
    expect(estimatePriceImpact(10, null)).toBeNull()
    expect(estimatePriceImpact(10, undefined)).toBeNull()
  })
  it('rejects nonsense input', () => {
    expect(estimatePriceImpact(-1, 100)).toBeNull()
    expect(estimatePriceImpact(Number.NaN, 100)).toBeNull()
  })
  it('is monotonic in position size and bounded below 1', () => {
    const a = estimatePriceImpact(100, 10_000)!
    const b = estimatePriceImpact(1_000, 10_000)!
    expect(b).toBeGreaterThan(a)
    expect(estimatePriceImpact(1e12, 10)!).toBeLessThan(1)
  })
})

describe('maxSellableUsd', () => {
  it('is the inverse of the impact formula', () => {
    const R = 250_000
    const v = maxSellableUsd(R, 0.01)!
    expect(estimatePriceImpact(v, R)).toBeCloseTo(0.01, 10)
  })
  it('handles bad input', () => {
    expect(maxSellableUsd(0)).toBeNull()
    expect(maxSellableUsd(100, 1)).toBeNull()
  })
})

describe('estimatedProceedsUsd', () => {
  it('discounts by impact', () => expect(estimatedProceedsUsd(50_000, 100_000)).toBeCloseTo(25_000))
})

describe('exitRating', () => {
  it('traffic light thresholds', () => {
    expect(exitRating(0.005)).toBe('easy')
    expect(exitRating(0.01)).toBe('easy')
    expect(exitRating(0.03)).toBe('moderate')
    expect(exitRating(0.2)).toBe('hard')
    expect(exitRating(0.5)).toBe('illiquid')
    expect(exitRating(null)).toBe('illiquid')
  })
})
