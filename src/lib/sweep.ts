/**
 * Sweep transaction building: for every selected token account
 *   burn(remaining balance)  – only if the balance is > 0 and the account isn't wrapped SOL
 *   closeAccount(→ owner)    – returns the rent deposit (~0.00204 SOL) to the wallet
 * Works for SPL Token and Token-2022 (same instruction layouts, different program id).
 */
import {
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  createNoopSigner,
  createTransactionMessage,
  getTransactionEncoder,
  type Instruction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  type Transaction,
  type TransactionSigner,
  type Blockhash,
} from '@solana/kit'
import { getBurnInstruction, getCloseAccountInstruction } from '@solana-program/token'

import { ProtectedTokenError, protectedMintLabel } from './never-burn'
import type { TokenAccountInfo } from './types'

export type SweepTarget = Pick<
  TokenAccountInfo,
  'pubkey' | 'mint' | 'programAddress' | 'amountRaw' | 'isNative' | 'lamports'
>

/** 8 accounts × (burn + close) ≈ 1,000 bytes – comfortably inside the 1,232-byte packet limit. */
export const MAX_ACCOUNTS_PER_TX = 8
export const TX_SIZE_LIMIT = 1232
/** Base fee per signature (lamports). */
export const BASE_FEE_LAMPORTS = 5000n

export function buildSweepInstructions(
  target: SweepTarget,
  owner: TransactionSigner,
  protectedMints?: ReadonlySet<string>,
): Instruction[] {
  // Last line of defence, independent of the UI: protected tokens with a balance are never touched.
  if (target.amountRaw > 0n) {
    const label = protectedMintLabel(target.mint, protectedMints)
    if (label) throw new ProtectedTokenError(target.mint, label)
  }
  const programAddress = address(target.programAddress)
  const account = address(target.pubkey)
  const ixs: Instruction[] = []
  if (target.amountRaw > 0n && !target.isNative) {
    ixs.push(
      getBurnInstruction(
        { account, mint: address(target.mint), authority: owner, amount: target.amountRaw },
        { programAddress },
      ),
    )
  }
  ixs.push(getCloseAccountInstruction({ account, destination: owner.address, owner }, { programAddress }))
  return ixs
}

export function planSweepBatches<T>(targets: readonly T[], maxPerTx = MAX_ACCOUNTS_PER_TX): T[][] {
  if (maxPerTx < 1) throw new Error('maxPerTx must be ≥ 1')
  const out: T[][] = []
  for (let i = 0; i < targets.length; i += maxPerTx) out.push(targets.slice(i, i + maxPerTx))
  return out
}

export interface SweepBlockhash {
  blockhash: string
  lastValidBlockHeight: bigint
}

/**
 * Compiles one unsigned transaction per batch. The owner is a no-op signer: the wallet adds
 * the real signature through Mobile Wallet Adapter `signTransactions`.
 * `feePayerAddress` (devnet fee sponsor) only pays the fee: it is never used by an instruction,
 * the owner still authorises every burn/close and receives the rent.
 */
export function buildSweepTransactions(
  batches: readonly (readonly SweepTarget[])[],
  ownerAddress: string,
  latestBlockhash: SweepBlockhash,
  protectedMints?: ReadonlySet<string>,
  feePayerAddress?: string,
): Transaction[] {
  const owner = createNoopSigner(address(ownerAddress))
  if (feePayerAddress === ownerAddress) feePayerAddress = undefined
  const feePayer = feePayerAddress ? createNoopSigner(address(feePayerAddress)) : owner
  const lifetime = {
    blockhash: latestBlockhash.blockhash as Blockhash,
    lastValidBlockHeight: latestBlockhash.lastValidBlockHeight,
  }
  return batches.map((batch) => {
    const instructions = batch.flatMap((t) => buildSweepInstructions(t, owner, protectedMints))
    const message = pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayerSigner(feePayer, m),
      (m) => setTransactionMessageLifetimeUsingBlockhash(lifetime, m),
      (m) => appendTransactionMessageInstructions(instructions, m),
    )
    return compileTransaction(message)
  })
}

export function transactionSize(tx: Transaction): number {
  return getTransactionEncoder().encode(tx).length
}

export interface SweepEstimate {
  accounts: number
  transactions: number
  reclaimLamports: bigint
  feeLamports: bigint
  netLamports: bigint
}

/** Rent returned minus base fees (wrapped-SOL accounts return their whole balance via close). */
export function estimateSweep(targets: readonly SweepTarget[], maxPerTx = MAX_ACCOUNTS_PER_TX): SweepEstimate {
  const transactions = targets.length === 0 ? 0 : Math.ceil(targets.length / maxPerTx)
  const reclaimLamports = targets.reduce((s, t) => s + t.lamports, 0n)
  const feeLamports = BigInt(transactions) * BASE_FEE_LAMPORTS
  return {
    accounts: targets.length,
    transactions,
    reclaimLamports,
    feeLamports,
    netLamports: reclaimLamports - feeLamports,
  }
}
