import { liquiditySummary, parsePools } from '../coingecko'
import { type Grade, reclaimBreakdown, type ReclaimRow } from '../grading'
import pools from './fixture-pools.json'

const row = (grade: Grade, extra: Partial<ReclaimRow> = {}): ReclaimRow => ({
  amountRaw: 100n,
  blocker: null,
  decimals: 6,
  grade,
  lamports: 2_039_280n,
  nonTransferable: false,
  recommended: false,
  valueUsd: null,
  ...extra,
})

describe('reclaimBreakdown', () => {
  it('explains every dead/dust/empty account: pre-selected + excluded = total', () => {
    const rows = [
      ...Array.from({ length: 11 }, () => row('empty', { amountRaw: 0n, recommended: true, valueUsd: 0 })),
      ...Array.from({ length: 15 }, () => row('dust', { recommended: true, valueUsd: 0.1 })),
      ...Array.from({ length: 7 }, () => row('dead', { recommended: true, valueUsd: 0.01 })),
      ...Array.from({ length: 294 }, () => row('dead')), // no price data on mainnet
      ...Array.from({ length: 3 }, () => row('dead', { amountRaw: 1n, decimals: 0 })), // NFT-like
      row('dead', { valueUsd: 4 }), // stale quote ≥ $1
      row('dead', { blocker: 'Account is frozen by the token issuer' }),
      row('healthy', { valueUsd: 300 }),
      row('unchecked'),
    ]
    const b = reclaimBreakdown(rows)
    expect(b.count).toBe(33)
    expect(b.byGrade).toEqual({ dead: 7, dust: 15, empty: 11 })
    expect(b.lamports).toBe(33n * 2_039_280n)
    expect(b.excluded).toEqual({ blocked: 1, nftOrSoulbound: 3, noPrice: 294, quoted: 1 })
    const deadDustEmpty = rows.filter((r) => ['dead', 'dust', 'empty'].includes(r.grade)).length
    const ex = b.excluded
    expect(b.count + ex.blocked + ex.nftOrSoulbound + ex.noPrice + ex.quoted).toBe(deadDustEmpty)
    // review rent excludes blocked accounts
    expect(b.reviewLamports).toBe(298n * 2_039_280n)
  })

  it('soulbound balances count as NFT/soulbound, not "no price"', () => {
    expect(reclaimBreakdown([row('dead', { nonTransferable: true })]).excluded.nftOrSoulbound).toBe(1)
  })
})

describe('liquiditySummary', () => {
  it('sums the full reserves of the listed pools (never smaller than the top pool)', () => {
    const list = parsePools(pools)
    const s = liquiditySummary(list, 1)
    const top = Math.max(...list.map((p) => p.reserveUsd ?? 0))
    expect(s.valueUsd).toBeGreaterThanOrEqual(top)
    expect(s.label).toMatch(/Liquidity \((top )?\d+ pools?\)/)
  })

  it('VINE-like case: token-side reserve $860K, top pool $1.19M → shows ≥ $1.19M', () => {
    const list = [{ reserveUsd: 1_193_640 }, { reserveUsd: 11_488 }, { reserveUsd: 4_182 }]
    const s = liquiditySummary(list, 860_019)
    expect(s.valueUsd).toBeCloseTo(1_209_310)
    expect(s.label).toBe('Liquidity (3 pools)')
  })

  it('labels a full page as top-N and falls back honestly without pools', () => {
    expect(
      liquiditySummary(
        Array.from({ length: 20 }, () => ({ reserveUsd: 1 })),
        5,
      ).label,
    ).toBe('Liquidity (top 20 pools)')
    expect(liquiditySummary([], 5)).toEqual({ label: 'Token-side liquidity', valueUsd: 5 })
    expect(liquiditySummary(undefined, null)).toEqual({ label: 'Token-side liquidity', valueUsd: null })
  })
})
