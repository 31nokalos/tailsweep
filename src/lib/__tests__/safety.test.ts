/**
 * Regression tests from the independent safety review: nothing of unknown or real value may be
 * pre-selected for burning, and a sweep must never run against a different network than shown.
 */
import { parseTokensMulti } from '../coingecko'
import { clusterMismatch, GENESIS_HASHES } from '../cluster-check'
import { isRecommendedForSweep } from '../grading'
import { parseTokenAccount } from '../token-accounts'
import { TOKEN_2022_PROGRAM } from '../types'

const facts = (over: Partial<Parameters<typeof isRecommendedForSweep>[3]> = {}) => ({
  amountRaw: 1_000_000n,
  decimals: 6,
  nonTransferable: false,
  requirePrice: true,
  ...over,
})

describe('pre-selection safety', () => {
  it('never pre-selects an unpriced balance on mainnet (LP tokens, own mints, unindexed tokens)', () => {
    expect(isRecommendedForSweep('dead', null, null, facts())).toBe(false)
  })
  it('never pre-selects NFTs (decimals 0, amount 1) – e.g. the Seeker Genesis Token – on any cluster', () => {
    expect(isRecommendedForSweep('dead', null, null, facts({ amountRaw: 1n, decimals: 0 }))).toBe(false)
    expect(isRecommendedForSweep('dead', null, null, facts({ amountRaw: 1n, decimals: 0, requirePrice: false }))).toBe(
      false,
    )
    expect(isRecommendedForSweep('dust', 0.01, null, facts({ amountRaw: 1n, decimals: 0 }))).toBe(false)
  })
  it('never pre-selects non-transferable (soulbound) Token-2022 balances', () => {
    expect(isRecommendedForSweep('dead', null, null, facts({ nonTransferable: true, requirePrice: false }))).toBe(false)
  })
  it('still pre-selects priced dust/dead below $1 and empty accounts', () => {
    expect(isRecommendedForSweep('dust', 0.3, null, facts())).toBe(true)
    expect(isRecommendedForSweep('dead', 0.5, null, facts())).toBe(true)
    expect(isRecommendedForSweep('empty', 0, null, facts({ amountRaw: 0n, decimals: 0 }))).toBe(true)
  })
  it('keeps pre-selecting unpriced test tokens on devnet/localnet (requirePrice = false)', () => {
    expect(isRecommendedForSweep('dead', null, null, facts({ requirePrice: false }))).toBe(true)
  })
})

describe('token account parsing', () => {
  it('flags non-transferable Token-2022 accounts', () => {
    const a = parseTokenAccount(
      {
        pubkey: 'Acc1111111111111111111111111111111111111111',
        account: {
          lamports: 2074080,
          data: {
            parsed: {
              type: 'account',
              info: {
                mint: 'MintSGT',
                owner: 'Owner',
                state: 'initialized',
                tokenAmount: { amount: '1', decimals: 0, uiAmount: 1, uiAmountString: '1' },
                extensions: [{ extension: 'immutableOwner' }, { extension: 'nonTransferableAccount' }],
              },
            },
          },
        },
      },
      TOKEN_2022_PROGRAM,
    )!
    expect(a.nonTransferable).toBe(true)
  })
})

describe('market data errors are not "not listed"', () => {
  it('rejects a response without a data array instead of treating every mint as unknown', () => {
    expect(() => parseTokensMulti({ error: 'upstream', status: 429 })).toThrow()
    expect(() => parseTokensMulti(null)).toThrow()
    expect(parseTokensMulti({ data: [] }).size).toBe(0)
  })
})

describe('clusterMismatch', () => {
  it('accepts the matching genesis hash', () => {
    expect(clusterMismatch('mainnet', GENESIS_HASHES.mainnet)).toBeNull()
    expect(clusterMismatch('devnet', GENESIS_HASHES.devnet)).toBeNull()
  })
  it('refuses a "Devnet" RPC URL that actually points at mainnet', () => {
    expect(clusterMismatch('devnet', GENESIS_HASHES.mainnet)).toMatch(/mainnet/i)
  })
  it('refuses a localnet entry that points at a public cluster', () => {
    expect(clusterMismatch('localnet', GENESIS_HASHES.mainnet)).toMatch(/mainnet/i)
    expect(clusterMismatch('localnet', 'SomeLocalGenesis1111111111111111111111111')).toBeNull()
  })
})
