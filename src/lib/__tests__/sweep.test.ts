import { AccountRole, address, createNoopSigner, getBase58Decoder } from '@solana/kit'
import {
  MAX_ACCOUNTS_PER_TX,
  TX_SIZE_LIMIT,
  buildSweepInstructions,
  buildSweepTransactions,
  estimateSweep,
  planSweepBatches,
  transactionSize,
  type SweepTarget,
} from '../sweep'
import { explorerUrl, solscanUrl } from '../explorer'
import { TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from '../types'

// Deterministic valid base58 32-byte addresses
function addr(i: number) {
  const bytes = new Uint8Array(32)
  bytes[0] = i + 1
  bytes[31] = 7
  return getBase58Decoder().decode(bytes) as string
}

const OWNER = addr(200)
const owner = createNoopSigner(address(OWNER))

const target = (i: number, over: Partial<SweepTarget> = {}): SweepTarget => ({
  pubkey: addr(i),
  mint: addr(100 + i),
  programAddress: i % 2 ? TOKEN_2022_PROGRAM : TOKEN_PROGRAM,
  amountRaw: 1_000_000n,
  isNative: false,
  lamports: 2_039_280n,
  ...over,
})

function u64le(data: ArrayLike<number>, offset: number) {
  let v = 0n
  for (let i = 7; i >= 0; i--) v = (v << 8n) | BigInt(data[offset + i])
  return v
}

describe('buildSweepInstructions', () => {
  it('burns the full balance, then closes to the owner (SPL Token)', () => {
    const [burn, close] = buildSweepInstructions(target(0, { amountRaw: 123456789n }), owner)
    expect(burn.programAddress).toBe(TOKEN_PROGRAM)
    expect(burn.data![0]).toBe(8) // Burn
    expect(u64le(burn.data!, 1)).toBe(123456789n)
    expect(burn.accounts!.map((a) => a.address)).toEqual([addr(0), addr(100), OWNER])
    expect(burn.accounts![0].role).toBe(AccountRole.WRITABLE)
    expect(burn.accounts![1].role).toBe(AccountRole.WRITABLE) // mint supply decreases
    expect(burn.accounts![2].role).toBe(AccountRole.READONLY_SIGNER)

    expect(close.programAddress).toBe(TOKEN_PROGRAM)
    expect(Array.from(close.data!)).toEqual([9]) // CloseAccount
    expect(close.accounts!.map((a) => a.address)).toEqual([addr(0), OWNER, OWNER])
    expect(close.accounts![1].role).toBe(AccountRole.WRITABLE) // rent destination
  })
  it('targets Token-2022 with the same layout', () => {
    const ixs = buildSweepInstructions(target(1), owner)
    expect(ixs.map((i) => i.programAddress)).toEqual([TOKEN_2022_PROGRAM, TOKEN_2022_PROGRAM])
  })
  it('only closes empty accounts', () => {
    const ixs = buildSweepInstructions(target(0, { amountRaw: 0n }), owner)
    expect(ixs).toHaveLength(1)
    expect(ixs[0].data![0]).toBe(9)
  })
  it('never burns wrapped SOL (close unwraps it instead)', () => {
    const ixs = buildSweepInstructions(target(0, { isNative: true, amountRaw: 5n }), owner)
    expect(ixs).toHaveLength(1)
    expect(ixs[0].data![0]).toBe(9)
  })
})

describe('batching + compiled transactions', () => {
  it('splits into ≤ 8 accounts per tx', () => {
    const b = planSweepBatches(Array.from({ length: 19 }, (_, i) => i))
    expect(b.map((x) => x.length)).toEqual([8, 8, 3])
    expect(planSweepBatches([])).toEqual([])
  })
  it('a full batch of burn+close fits the packet limit, mixed programs', () => {
    const targets = Array.from({ length: MAX_ACCOUNTS_PER_TX }, (_, i) => target(i))
    const txs = buildSweepTransactions(planSweepBatches(targets), OWNER, {
      blockhash: addr(250),
      lastValidBlockHeight: 100n,
    })
    expect(txs).toHaveLength(1)
    const size = transactionSize(txs[0])
    expect(size).toBeLessThanOrEqual(TX_SIZE_LIMIT)
    // one required signature (the owner, also fee payer), still unsigned
    const sigs = Object.entries(txs[0].signatures)
    expect(sigs).toHaveLength(1)
    expect(sigs[0][0]).toBe(OWNER)
    expect(sigs[0][1]).toBeNull()
  })
  it('estimates reclaim and fees', () => {
    const e = estimateSweep(Array.from({ length: 10 }, (_, i) => target(i)))
    expect(e.transactions).toBe(2)
    expect(e.reclaimLamports).toBe(20_392_800n)
    expect(e.feeLamports).toBe(10_000n)
    expect(e.netLamports).toBe(20_382_800n)
  })
})

describe('explorer links', () => {
  it('adds cluster params', () => {
    expect(explorerUrl('devnet', 'tx/abc')).toBe('https://explorer.solana.com/tx/abc?cluster=devnet')
    expect(explorerUrl('mainnet', 'tx/abc')).toBe('https://explorer.solana.com/tx/abc')
    expect(explorerUrl('localnet', 'tx/abc', 'http://localhost:8899')).toBe(
      'https://explorer.solana.com/tx/abc?cluster=custom&customUrl=http%3A%2F%2Flocalhost%3A8899',
    )
    expect(solscanUrl('devnet', 'tx/abc')).toBe('https://solscan.io/tx/abc?cluster=devnet')
  })
})
