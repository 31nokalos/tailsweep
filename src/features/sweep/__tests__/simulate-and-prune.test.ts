import { getBase58Decoder } from '@solana/kit'

import type { AppRpc } from '@/data/rpc'
import { buildSweepTransactions, type SweepTarget } from '@/lib/sweep'
import { TOKEN_PROGRAM } from '@/lib/types'
import { simulateAndPrune, SweepError } from '../execute-sweep'

function addr(i: number) {
  const b = new Uint8Array(32)
  b[0] = i + 1
  b[31] = 5
  return getBase58Decoder().decode(b)
}
const OWNER = addr(200)
const t = (i: number, amountRaw = 10n): SweepTarget => ({
  amountRaw,
  isNative: false,
  lamports: 2_039_280n,
  mint: addr(100 + i),
  programAddress: TOKEN_PROGRAM,
  pubkey: addr(i),
})
const build = (batch: SweepTarget[]) =>
  buildSweepTransactions([batch], OWNER, { blockhash: addr(250), lastValidBlockHeight: 10n })[0]
const label = (x: SweepTarget) => x.pubkey.slice(0, 4)

/** Fake RPC answering simulateTransaction from a scripted list of errors (null = success). */
function fakeRpc(errors: unknown[]) {
  let call = 0
  return {
    calls: () => call,
    rpc: {
      simulateTransaction: () => ({ send: async () => ({ value: { err: errors[call++] ?? null, logs: [] } }) }),
    } as unknown as AppRpc,
  }
}

describe('simulateAndPrune (skip one un-closable account instead of aborting)', () => {
  it('drops the account an instruction error points at and re-simulates the rest', async () => {
    // batch [A, B, C], each burn+close (2 ix). Instruction 2 = B's burn → B is frozen (Custom 17).
    const { rpc, calls } = fakeRpc([{ InstructionError: [2, { Custom: 17 }] }, null])
    const res = await simulateAndPrune({ batches: [[t(0), t(1), t(2)]], build, label, rpc })
    expect(res.batches).toEqual([[t(0), t(2)]])
    expect(res.skipped).toHaveLength(1)
    expect(res.skipped[0].target).toEqual(t(1))
    expect(res.skipped[0].reason).toBe('Account is frozen')
    expect(calls()).toBe(2)
  })
  it('keeps other batches untouched and drops a batch that ends up empty', async () => {
    const { rpc } = fakeRpc([null, { InstructionError: [0, { Custom: 17 }] }])
    const res = await simulateAndPrune({ batches: [[t(0), t(1)], [t(2)]], build, label, rpc })
    expect(res.batches).toEqual([[t(0), t(1)]])
    expect(res.skipped.map((s) => s.target)).toEqual([t(2)])
  })
  it('aborts when the failure cannot be pinned on one account (e.g. fee payer)', async () => {
    const { rpc } = fakeRpc(['InsufficientFundsForFee'])
    await expect(simulateAndPrune({ batches: [[t(0), t(1)]], build, label, rpc })).rejects.toThrow(SweepError)
  })
  it('aborts when nothing is left to sweep', async () => {
    const { rpc } = fakeRpc([{ InstructionError: [0, { Custom: 17 }] }])
    await expect(simulateAndPrune({ batches: [[t(0)]], build, label, rpc })).rejects.toThrow(/None of the selected/)
  })
})
