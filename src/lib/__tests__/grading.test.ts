import {
  explainGrade,
  gradeAccount,
  isRecommendedForSweep,
  healthScore,
  PRESELECT_GRADES,
  summarize,
  sweepBlocker,
  THRESHOLDS,
  tokenChange24hPct,
} from '../grading'
import type { MarketInfo, TokenAccountInfo } from '../types'

const market = (over: Partial<MarketInfo> = {}): MarketInfo => ({
  mint: 'M',
  name: 'Test',
  symbol: 'TST',
  decimals: 6,
  imageUrl: null,
  priceUsd: 1,
  fdvUsd: null,
  marketCapUsd: null,
  reserveUsd: 1_000_000,
  volume24hUsd: 1_000_000,
  coingeckoCoinId: null,
  topPoolAddress: null,
  topPool: null,
  ...over,
})

const g = (amount: number, m: MarketInfo | null, status: 'ok' | 'pending' | 'error' = 'ok') =>
  gradeAccount({ amountRaw: BigInt(Math.round(amount * 1e6)), uiAmount: amount, market: m, marketStatus: status })

describe('gradeAccount', () => {
  it('zero balance is empty, regardless of market data', () => {
    expect(g(0, market())).toBe('empty')
    expect(g(0, null, 'error')).toBe('empty')
  })
  it('never calls a token dead before CoinGecko answered', () => {
    expect(g(5, null, 'pending')).toBe('unchecked')
    expect(g(5, null, 'error')).toBe('unchecked')
  })
  it('unknown to CoinGecko / no price / zero volume is dead', () => {
    expect(g(5, null)).toBe('dead')
    expect(g(5, market({ priceUsd: null }))).toBe('dead')
    expect(g(5, market({ priceUsd: 0 }))).toBe('dead')
    expect(g(5, market({ volume24hUsd: 0 }))).toBe('dead')
    expect(g(5, market({ volume24hUsd: null }))).toBe('dead')
  })
  it('value under $0.50 is dust, even for liquid tokens', () => {
    expect(g(0.49, market())).toBe('dust')
    expect(g(THRESHOLDS.dustUsd, market())).not.toBe('dust')
  })
  it('healthy needs both volume ≥ $10k and reserve ≥ $50k', () => {
    expect(g(10, market({ volume24hUsd: 10_000, reserveUsd: 50_000 }))).toBe('healthy')
    expect(g(10, market({ volume24hUsd: 9_999, reserveUsd: 1e9 }))).toBe('thin')
    expect(g(10, market({ volume24hUsd: 1e9, reserveUsd: 49_999 }))).toBe('thin')
    expect(g(10, market({ volume24hUsd: 1e9, reserveUsd: null }))).toBe('thin')
  })
  it('pre-selection only covers dead, dust and empty', () => {
    expect([...PRESELECT_GRADES].sort()).toEqual(['dead', 'dust', 'empty'])
  })
})

describe('healthScore / summarize', () => {
  it('empty wallet is perfectly healthy', () => {
    expect(healthScore([])).toBe(100)
  })
  it('all healthy = 100, all clutter = 0', () => {
    expect(healthScore([{ grade: 'healthy', valueUsd: 50 }])).toBe(100)
    expect(
      healthScore([
        { grade: 'dead', valueUsd: null },
        { grade: 'empty', valueUsd: 0 },
      ]),
    ).toBe(0)
  })
  it('mixes tidiness (60%) and liquid value share (40%)', () => {
    // 1 of 4 accounts clutter → tidy 0.75; healthy value 75 of 100 → 0.75 ⇒ 75
    const rows = [
      { grade: 'healthy' as const, valueUsd: 75 },
      { grade: 'thin' as const, valueUsd: 25 },
      { grade: 'thin' as const, valueUsd: 0 },
      { grade: 'dead' as const, valueUsd: null },
    ]
    expect(healthScore(rows)).toBe(75)
  })
  it('ignores unchecked rows', () => {
    expect(
      healthScore([
        { grade: 'healthy', valueUsd: 1 },
        { grade: 'unchecked', valueUsd: null },
      ]),
    ).toBe(100)
  })
  it('summarize buckets counts and values', () => {
    const s = summarize([
      { grade: 'healthy', valueUsd: 10 },
      { grade: 'dust', valueUsd: 0.1 },
      { grade: 'dust', valueUsd: 0.2 },
      { grade: 'empty', valueUsd: null },
    ])
    expect(s.accountCount).toBe(4)
    expect(s.buckets.dust.count).toBe(2)
    expect(s.buckets.dust.valueUsd).toBeCloseTo(0.3)
    expect(s.totalValueUsd).toBeCloseTo(10.3)
  })
})

describe('sweepBlocker', () => {
  const OWNER = 'Owner1111111111111111111111111111111111111'
  const acct = (over: Partial<TokenAccountInfo> = {}): TokenAccountInfo => ({
    pubkey: 'Acc',
    mint: 'Mint',
    owner: OWNER,
    program: 'token',
    programAddress: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
    amountRaw: 5n,
    decimals: 0,
    uiAmount: 5,
    lamports: 2039280n,
    state: 'initialized',
    isNative: false,
    closeAuthority: null,
    withheldAmount: 0n,
    nonTransferable: false,
    ...over,
  })
  it('allows normal accounts', () => expect(sweepBlocker(acct(), OWNER)).toBeNull())
  it('blocks frozen accounts', () => expect(sweepBlocker(acct({ state: 'frozen' }), OWNER)).toMatch(/frozen/))
  it('blocks foreign close authority', () =>
    expect(sweepBlocker(acct({ closeAuthority: 'Someone' }), OWNER)).toMatch(/close authority/))
  it('allows close authority = owner', () => expect(sweepBlocker(acct({ closeAuthority: OWNER }), OWNER)).toBeNull())
  it('blocks wrapped SOL with balance but allows empty wSOL', () => {
    expect(sweepBlocker(acct({ isNative: true }), OWNER)).toMatch(/Wrapped SOL/)
    expect(sweepBlocker(acct({ isNative: true, amountRaw: 0n }), OWNER)).toBeNull()
  })
  it('blocks Token-2022 accounts with withheld fees', () =>
    expect(sweepBlocker(acct({ withheldAmount: 1n }), OWNER)).toMatch(/fees/))
  it('blocks accounts of another owner', () => expect(sweepBlocker(acct(), 'Other')).toMatch(/Not owned/))
})

describe('tokenChange24hPct', () => {
  const pool = {
    address: 'P',
    name: 'X/SOL',
    dexId: null,
    reserveUsd: 1,
    volume24hUsd: 1,
    priceChange24hPct: 25,
    baseMint: 'M',
    quoteMint: 'SOL',
    baseTokenPriceUsd: 1,
    quoteTokenPriceUsd: 1,
    createdAt: null,
  }
  it('uses pool change when token is base', () => expect(tokenChange24hPct(market({ topPool: pool }))).toBe(25))
  it('inverts pool change when token is quote', () =>
    expect(tokenChange24hPct(market({ topPool: { ...pool, baseMint: 'X', quoteMint: 'M' } }))).toBeCloseTo(-20))
  it('null without pool', () => expect(tokenChange24hPct(market())).toBeNull())
})

describe('explainGrade', () => {
  it('explains thin with the failing thresholds', () => {
    expect(explainGrade('thin', market({ volume24hUsd: 500, reserveUsd: 1e6 }), 10)).toMatch(
      /24h volume \$500\.00 < \$10k/,
    )
  })
  it('explains dead for unknown tokens', () => expect(explainGrade('dead', null, null)).toMatch(/no on-chain market/))
})

describe('isRecommendedForSweep', () => {
  const f = { amountRaw: 5n, decimals: 6, nonTransferable: false, requirePrice: true }
  it('pre-selects priced dead/dust and empty accounts when sweepable', () => {
    expect(isRecommendedForSweep('dead', 0.2, null, f)).toBe(true)
    expect(isRecommendedForSweep('dust', 0.3, null, f)).toBe(true)
    expect(isRecommendedForSweep('empty', 0, null, { ...f, amountRaw: 0n })).toBe(true)
  })
  it('never pre-selects healthy, thin, unchecked or blocked accounts', () => {
    expect(isRecommendedForSweep('healthy', 0.1, null, f)).toBe(false)
    expect(isRecommendedForSweep('thin', 0.1, null, f)).toBe(false)
    expect(isRecommendedForSweep('unchecked', null, null, f)).toBe(false)
    expect(isRecommendedForSweep('dead', 0.1, 'Account is frozen', f)).toBe(false)
  })
  it('does not pre-select dead tokens that still show a paper value ≥ $1', () => {
    expect(isRecommendedForSweep('dead', 11_981.65, null, f)).toBe(false)
    expect(isRecommendedForSweep('dead', 0.99, null, f)).toBe(true)
  })
  it('does not pre-select unpriced balances where value matters (mainnet)', () => {
    expect(isRecommendedForSweep('dead', null, null, f)).toBe(false)
    expect(isRecommendedForSweep('dead', null, null, { ...f, requirePrice: false })).toBe(true)
  })
})
