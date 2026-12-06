import { buildHealthReport, extractSignature } from '../report'

const counts = { dead: 5, dust: 16, empty: 40, healthy: 30, thin: 1, unchecked: 0 }

describe('health report', () => {
  it('is compact, deterministic and attributes CoinGecko', () => {
    const text = buildHealthReport({
      counts,
      network: 'Devnet',
      owner: 'FYJhrFW4mBnMk8BcrpsR8sgXhDcFV2wtWoyENcZBjVq8',
      reclaimAccounts: 56,
      reclaimLamports: 84_700_000n,
      score: 61,
      timestamp: new Date('2026-12-05T23:00:00.123Z'),
      totalValueUsd: 5644.2,
    })
    expect(text).toBe(
      [
        'TailSweep wallet health report',
        'Wallet: FYJhrFW4mBnMk8BcrpsR8sgXhDcFV2wtWoyENcZBjVq8',
        'Network: Devnet',
        'Time: 2026-12-05T23:00:00Z',
        'Health score: 61/100 (Cluttered)',
        'Token accounts: 92 (healthy 30, thin 1, dust 16, dead 5, empty 40)',
        'Token value: $5,644',
        'Reclaimable rent: 0.0847 SOL from 56 accounts',
        'Data provided by CoinGecko (coingecko.com)',
        'Signed by the wallet owner. This is not a transaction.',
      ].join('\n'),
    )
  })

  it('extracts the signature from either MWA payload shape', () => {
    const msg = new Uint8Array([1, 2, 3])
    const sig = new Uint8Array(64).fill(7)
    expect(extractSignature(msg, sig)).toEqual(sig)
    expect(extractSignature(msg, new Uint8Array([...msg, ...sig]))).toEqual(sig)
    expect(() => extractSignature(msg, new Uint8Array(10))).toThrow()
  })
})
