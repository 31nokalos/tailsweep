import { createNoopSigner, address, getBase58Decoder } from '@solana/kit'
import { SGT_GROUP_ADDRESS } from '@solana-mobile/skr-genesis-token'

import {
  NEVER_BURN_MINTS,
  neverBurnBlocker,
  ProtectedTokenError,
  protectionBlocker,
  protectedMintLabel,
  SGT_GROUP_MINT,
} from '../never-burn'
import { buildSweepInstructions, buildSweepTransactions, type SweepTarget } from '../sweep'
import { TOKEN_2022_PROGRAM, TOKEN_PROGRAM, WRAPPED_SOL_MINT } from '../types'

const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const USDT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB'

function addr(i: number) {
  const b = new Uint8Array(32)
  b[0] = i + 1
  b[31] = 3
  return getBase58Decoder().decode(b)
}
const OWNER = addr(200)
const SGT_MINT = addr(150) // an individual Seeker Genesis Token mint (one per device)

const target = (mint: string, amountRaw: bigint, over: Partial<SweepTarget> = {}): SweepTarget => ({
  amountRaw,
  isNative: mint === WRAPPED_SOL_MINT,
  lamports: 2_039_280n,
  mint,
  programAddress: TOKEN_PROGRAM,
  pubkey: addr(1),
  ...over,
})

describe('never-burn list', () => {
  it('hard-codes wrapped SOL, USDC, USDT and the Seeker Genesis Token group', () => {
    expect(Object.keys(NEVER_BURN_MINTS).sort()).toEqual([WRAPPED_SOL_MINT, USDC, USDT, SGT_GROUP_MINT].sort())
    expect(protectedMintLabel(USDC)).toBe('USDC')
    expect(protectedMintLabel(addr(9))).toBeNull()
  })
  it('uses the SGT group address from @solana-mobile/skr-genesis-token', () => {
    expect(SGT_GROUP_MINT).toBe(String(SGT_GROUP_ADDRESS))
  })
  it('treats detected SGT mints as protected', () => {
    expect(protectedMintLabel(SGT_MINT, new Set([SGT_MINT]))).toBe('Seeker Genesis Token')
  })
  it('blocks protected accounts with a balance, but allows closing them when empty', () => {
    expect(neverBurnBlocker({ amountRaw: 5n, mint: USDT })).toMatch(/USDT is never burned/)
    expect(neverBurnBlocker({ amountRaw: 0n, mint: USDT })).toBeNull()
    expect(neverBurnBlocker({ amountRaw: 1n, mint: SGT_MINT }, new Set([SGT_MINT]))).toMatch(/Seeker Genesis Token/)
  })
})

describe('protectionBlocker (selection)', () => {
  const sgtAccount = { amountRaw: 1n, decimals: 0, mint: SGT_MINT, program: 'token-2022' as const }
  it('blocks a detected SGT', () => {
    expect(protectionBlocker(sgtAccount, { mints: new Set([SGT_MINT]), status: 'ok' })).toMatch(/Seeker Genesis/)
  })
  it('blocks funded Token-2022 single-unit tokens until the SGT lookup succeeded', () => {
    expect(protectionBlocker(sgtAccount, { mints: new Set(), status: 'pending' })).toMatch(/Checking/)
    expect(protectionBlocker(sgtAccount, { mints: new Set(), status: 'error' })).toMatch(/Couldn't verify/)
    expect(protectionBlocker(sgtAccount, { mints: new Set(), status: 'ok' })).toBeNull()
  })
  it('does not block ordinary SPL tokens while the lookup is pending', () => {
    expect(
      protectionBlocker(
        { amountRaw: 10n, decimals: 6, mint: addr(5), program: 'token' },
        { mints: new Set(), status: 'pending' },
      ),
    ).toBeNull()
  })
})

describe('sweep builder refuses protected tokens', () => {
  const owner = createNoopSigner(address(OWNER))
  it('throws for USDC/USDT/wSOL/SGT-group balances', () => {
    for (const mint of [USDC, USDT, WRAPPED_SOL_MINT, SGT_GROUP_MINT]) {
      expect(() => buildSweepInstructions(target(mint, 1n), owner)).toThrow(ProtectedTokenError)
    }
  })
  it('throws for a detected SGT mint passed in as protected', () => {
    const t = target(SGT_MINT, 1n, { programAddress: TOKEN_2022_PROGRAM })
    expect(() => buildSweepInstructions(t, owner)).not.toThrow() // unknown to the builder alone…
    expect(() => buildSweepInstructions(t, owner, new Set([SGT_MINT]))).toThrow(/Seeker Genesis Token/) // …protected when passed
    expect(() =>
      buildSweepTransactions([[t]], OWNER, { blockhash: addr(250), lastValidBlockHeight: 1n }, new Set([SGT_MINT])),
    ).toThrow(ProtectedTokenError)
  })
  it('still closes empty protected accounts (close only, no burn)', () => {
    const ixs = buildSweepInstructions(target(USDC, 0n), owner)
    expect(ixs).toHaveLength(1)
    expect(ixs[0].data![0]).toBe(9) // CloseAccount
  })
})
