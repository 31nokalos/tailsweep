import { chunk, dexLabel, ohlcvStats, parseOhlcv, parsePools, parseSolPrice, parseTokensMulti } from '../coingecko'

const tokens = require('./fixture-tokens-multi.json')
const ohlcv = require('./fixture-ohlcv.json')
const pools = require('./fixture-pools.json')

const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'

describe('parseTokensMulti', () => {
  it('maps tokens by mint with numeric fields and the joined top pool', () => {
    const map = parseTokensMulti(tokens)
    const bonk = map.get(BONK)!
    expect(bonk.symbol).toBe('Bonk')
    expect(bonk.priceUsd).toBeGreaterThan(0)
    expect(bonk.volume24hUsd).toBeGreaterThan(0)
    expect(bonk.reserveUsd).toBeGreaterThan(0)
    expect(bonk.imageUrl).toMatch(/^https:\/\//)
    expect(bonk.topPool?.address).toBe(bonk.topPoolAddress)
    expect(bonk.topPool?.baseMint).toBe(BONK)
  })
  it('tolerates junk', () => {
    // Malformed bodies are errors (→ Unchecked), never "nothing listed" (→ Dead).
    expect(() => parseTokensMulti(null)).toThrow()
    expect(() => parseTokensMulti({ data: 'x' })).toThrow()
    expect(
      parseTokensMulti({ data: [{ attributes: { address: 'A', price_usd: null, image_url: 'missing.png' } }] }).get(
        'A',
      ),
    ).toMatchObject({
      priceUsd: null,
      imageUrl: null,
      topPool: null,
    })
  })
})

describe('parseOhlcv / ohlcvStats', () => {
  it('returns ascending candles', () => {
    const pts = parseOhlcv(ohlcv)
    expect(pts.length).toBeGreaterThan(2)
    for (let i = 1; i < pts.length; i++) expect(pts[i].t).toBeGreaterThan(pts[i - 1].t)
    const s = ohlcvStats(pts)!
    expect(s.high).toBeGreaterThanOrEqual(s.low)
    expect(s.last).toBe(pts[pts.length - 1].c)
  })
  it('empty on bad input', () => {
    expect(parseOhlcv({})).toEqual([])
    expect(ohlcvStats([])).toBeNull()
  })
})

describe('parsePools', () => {
  it('sorts by reserve and resolves dex', () => {
    const p = parsePools(pools)
    expect(p.length).toBe(3)
    expect((p[0].reserveUsd ?? 0) >= (p[1].reserveUsd ?? 0)).toBe(true)
    expect(p[0].dexId).toBeTruthy()
  })
  it('labels dexes', () => {
    expect(dexLabel('orca')).toBe('Orca')
    expect(dexLabel('some-new-dex')).toBe('Some New DEX')
    expect(dexLabel(null)).toBe('DEX')
  })
})

describe('misc', () => {
  it('parseSolPrice', () =>
    expect(parseSolPrice({ solana: { usd: 57.1, usd_24h_change: -2 } })).toEqual({ usd: 57.1, change24hPct: -2 }))
  it('chunk by 30', () => {
    const c = chunk(
      Array.from({ length: 65 }, (_, i) => i),
      30,
    )
    expect(c.map((x) => x.length)).toEqual([30, 30, 5])
  })
})
