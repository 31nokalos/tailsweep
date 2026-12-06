import { TOKEN_2022_PROGRAM, TOKEN_PROGRAM, WRAPPED_SOL_MINT, type TokenAccountInfo } from './types'

type Json = Record<string, any>

/**
 * Normalises one entry of `getTokenAccountsByOwner(owner, { programId }, { encoding: 'jsonParsed' })`.
 * Returns null for anything that isn't a parsed token account.
 */
export function parseTokenAccount(entry: Json, programAddress: string): TokenAccountInfo | null {
  const pubkey = String(entry?.pubkey ?? '')
  const account = entry?.account
  const parsed = account?.data?.parsed
  if (!pubkey || !parsed || parsed.type !== 'account') return null
  const info = parsed.info ?? {}
  const ta = info.tokenAmount ?? {}
  let amountRaw: bigint
  try {
    amountRaw = BigInt(String(ta.amount ?? '0'))
  } catch {
    return null
  }
  const decimals = Number(ta.decimals ?? 0)
  const uiAmount = ta.uiAmountString !== undefined ? Number(ta.uiAmountString) : Number(ta.uiAmount ?? 0)
  const extensions: Json[] = Array.isArray(info.extensions) ? info.extensions : []
  const feeExt = extensions.find((e) => e?.extension === 'transferFeeAmount')
  let withheld = 0n
  try {
    withheld = BigInt(String(feeExt?.state?.withheldAmount ?? '0'))
  } catch {
    withheld = 0n
  }
  return {
    pubkey,
    mint: String(info.mint ?? ''),
    owner: String(info.owner ?? ''),
    program: programAddress === TOKEN_2022_PROGRAM ? 'token-2022' : 'token',
    programAddress,
    amountRaw,
    decimals,
    uiAmount: Number.isFinite(uiAmount) ? uiAmount : 0,
    lamports: BigInt(String(account?.lamports ?? '0')),
    state: String(info.state ?? 'initialized'),
    isNative: Boolean(info.isNative) || info.mint === WRAPPED_SOL_MINT,
    closeAuthority: typeof info.closeAuthority === 'string' ? info.closeAuthority : null,
    withheldAmount: withheld,
    nonTransferable: extensions.some((e) => e?.extension === 'nonTransferableAccount'),
  }
}

export function parseTokenAccounts(entries: readonly Json[], programAddress: string): TokenAccountInfo[] {
  return entries.map((e) => parseTokenAccount(e, programAddress)).filter((a): a is TokenAccountInfo => a !== null)
}

export const TOKEN_PROGRAMS = [TOKEN_PROGRAM, TOKEN_2022_PROGRAM] as const
