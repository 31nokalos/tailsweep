/**
 * Tokens TailSweep never burns, no matter what the user selects. Accounts holding them may only be
 * closed when they are already empty (closing an empty account burns nothing and returns rent).
 *
 * - Hard-coded mints: wrapped SOL, mainnet USDC/USDT and the Seeker Genesis Token group mint.
 * - Seeker Genesis Tokens themselves are one Token-2022 mint *per device* (members of the SGT
 *   group), so they can't be hard-coded: the wallet's SGT mints are detected on-chain with
 *   `@solana-mobile/skr-genesis-token` and passed in as `extraMints`.
 */
export const SGT_GROUP_MINT = 'GT22s89nU4iWFkNXj1Bw6uYhJJWDRPpShHt4Bk8f99Te'

export const NEVER_BURN_MINTS: Readonly<Record<string, string>> = {
  So11111111111111111111111111111111111111112: 'Wrapped SOL',
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'USDC',
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'USDT',
  [SGT_GROUP_MINT]: 'Seeker Genesis Token',
}

/** Label of a protected mint ("USDC", "Seeker Genesis Token"…), or null if it may be burned. */
export function protectedMintLabel(mint: string, extraMints?: ReadonlySet<string>): string | null {
  return NEVER_BURN_MINTS[mint] ?? (extraMints?.has(mint) ? 'Seeker Genesis Token' : null)
}

/** Why this account must not be swept (protected mint with a balance), or null. */
export function neverBurnBlocker(
  account: { mint: string; amountRaw: bigint },
  extraMints?: ReadonlySet<string>,
): string | null {
  if (account.amountRaw === 0n) return null // empty: close only, nothing is burned
  const label = protectedMintLabel(account.mint, extraMints)
  return label ? `${label} is never burned by TailSweep` : null
}

export interface SgtCheck {
  /** Result of the on-chain Seeker Genesis Token lookup for this wallet. */
  status: 'ok' | 'pending' | 'error'
  mints: ReadonlySet<string>
}

/**
 * Full protection check used by the selection UI: hard-coded mints, the wallet's SGT mints, and –
 * while the SGT lookup hasn't succeeded – any funded Token-2022 single-unit token (what an SGT looks
 * like), so a slow or failed lookup can never expose a Seeker Genesis Token to a burn.
 */
export function protectionBlocker(
  account: { mint: string; amountRaw: bigint; decimals: number; program: 'token' | 'token-2022' },
  sgt: SgtCheck,
): string | null {
  const direct = neverBurnBlocker(account, sgt.mints)
  if (direct) return direct
  if (account.amountRaw > 0n && account.program === 'token-2022' && account.decimals === 0 && sgt.status !== 'ok') {
    return sgt.status === 'pending'
      ? 'Checking whether this is a Seeker Genesis Token…'
      : "Couldn't verify this isn't a Seeker Genesis Token – pull to refresh"
  }
  return null
}

export class ProtectedTokenError extends Error {
  constructor(
    readonly mint: string,
    label: string,
  ) {
    super(`Refusing to burn ${label} (${mint}). Protected tokens are never burned.`)
    this.name = 'ProtectedTokenError'
  }
}
