import {
  address,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  getTransactionCodec,
  type Signature,
  type Transaction,
} from '@solana/kit'

import { type AppRpc, getRpc } from '@/data/rpc'
import { clusterMismatch } from '@/lib/cluster-check'
import type { ClusterKind } from '@/lib/explorer'
import { formatSol } from '@/lib/format'
import { BASE_FEE_LAMPORTS, buildSweepTransactions, planSweepBatches, type SweepTarget } from '@/lib/sweep'
import { describeInstructionError, targetIndexForInstruction } from '@/lib/tx-errors'

export type SweepPhase = 'preparing' | 'simulating' | 'signing' | 'sending' | 'confirming'

export interface SweepBatchResult {
  index: number
  targets: SweepTarget[]
  signature: string | null
  status: 'confirmed' | 'failed'
  error?: string
}

export interface SweepResult {
  batches: SweepBatchResult[]
  balanceBefore: bigint
  balanceAfter: bigint
}

export class SweepError extends Error {
  constructor(
    message: string,
    readonly stage: SweepPhase,
  ) {
    super(message)
    this.name = 'SweepError'
  }
}

/** Instructions per target in a batch (burn+close = 2, close only = 1) – mirrors buildSweepInstructions. */
function instructionCounts(batch: readonly SweepTarget[]) {
  return batch.map((t) => (t.amountRaw > 0n && !t.isNative ? 2 : 1))
}

/** Decodes wallet-signed transactions and checks the owner actually signed them. */
export function decodeSigned(signedRaw: Transaction[], expected: number, owner: string) {
  if (!Array.isArray(signedRaw) || signedRaw.length !== expected) {
    throw new SweepError('The wallet returned an unexpected number of signed transactions.', 'signing')
  }
  const codec = getTransactionCodec()
  const signed = signedRaw.map((t) => codec.decode(codec.encode(t)))
  for (const tx of signed) {
    if (!tx.signatures[address(owner)]) throw new SweepError('The wallet did not sign every transaction.', 'signing')
  }
  return signed
}

/** Submits signed transactions through the app's RPC; returns signature or error per transaction. */
export async function submitSigned(rpc: AppRpc, signed: Transaction[]) {
  const out: { signature: Signature | null; error?: string }[] = []
  for (const tx of signed) {
    try {
      const signature = getSignatureFromTransaction(tx as Parameters<typeof getSignatureFromTransaction>[0])
      await rpc
        .sendTransaction(getBase64EncodedWireTransaction(tx), { encoding: 'base64', preflightCommitment: 'confirmed' })
        .send()
      out.push({ signature })
    } catch (e) {
      out.push({ error: (e instanceof Error ? e.message : String(e)).slice(0, 200), signature: null })
    }
  }
  return out
}

/** Refuses to build anything when the RPC serves a different network than the app shows. */
export async function assertCluster(rpc: AppRpc, kind: ClusterKind) {
  const genesis = await rpc.getGenesisHash().send()
  const problem = clusterMismatch(kind, String(genesis))
  if (problem) throw new SweepError(`${problem} Nothing was signed.`, 'preparing')
}

export async function simulateOrThrow(
  rpc: AppRpc,
  tx: Transaction,
  describe: (instructionIndex: number | null) => string = () => '',
) {
  const sim = await rpc
    .simulateTransaction(getBase64EncodedWireTransaction(tx), {
      commitment: 'confirmed',
      encoding: 'base64',
      replaceRecentBlockhash: true,
      sigVerify: false,
    })
    .send()
  if (sim.value.err) {
    const { instructionIndex, message } = describeInstructionError(sim.value.err)
    throw new SweepError(
      `Simulation failed – ${describe(instructionIndex)}${message}. Nothing was signed.`,
      'simulating',
    )
  }
}

function simulate(rpc: AppRpc, tx: Transaction, batch: readonly SweepTarget[], label: (t: SweepTarget) => string) {
  return simulateOrThrow(rpc, tx, (instructionIndex) => {
    const ti = instructionIndex === null ? null : targetIndexForInstruction(instructionCounts(batch), instructionIndex)
    return ti !== null ? `${label(batch[ti])}: ` : ''
  })
}

/** Polls signature statuses until every signature is confirmed/failed or the blockhash expires. */
export async function confirmAll(rpc: AppRpc, signatures: Signature[], lastValidBlockHeight: bigint) {
  const final = new Map<string, { ok: boolean; error?: string }>()
  let expired = false
  for (;;) {
    const pending = signatures.filter((s) => !final.has(s))
    if (pending.length === 0) return final
    const { value } = await rpc.getSignatureStatuses(pending).send()
    value.forEach((status, i) => {
      if (!status) return
      if (status.err) final.set(pending[i], { ok: false, error: describeInstructionError(status.err).message })
      else if (status.confirmationStatus === 'confirmed' || status.confirmationStatus === 'finalized')
        final.set(pending[i], { ok: true })
    })
    if (signatures.every((s) => final.has(s))) return final
    if (expired) {
      for (const s of signatures)
        if (!final.has(s)) final.set(s, { ok: false, error: 'Not confirmed before the blockhash expired' })
      return final
    }
    expired = (await rpc.getBlockHeight({ commitment: 'confirmed' }).send()) > lastValidBlockHeight
    await new Promise((r) => setTimeout(r, 1000))
  }
}

/**
 * 1. build burn+close transactions (≤ 8 accounts each) and pre-flight them with simulateTransaction,
 * 2. ask the wallet to sign them all in ONE Mobile Wallet Adapter request (`signTransactions`),
 * 3. submit through the app's own RPC (works on devnet, mainnet and a local validator), then confirm.
 */
export async function executeSweep({
  clusterKind,
  label,
  onPhase,
  owner,
  rpcUrl,
  signTransactions,
  targets,
}: {
  clusterKind: ClusterKind
  label: (t: SweepTarget) => string
  onPhase: (phase: SweepPhase) => void
  owner: string
  rpcUrl: string
  signTransactions: (txs: Transaction[]) => Promise<Transaction[]>
  targets: SweepTarget[]
}): Promise<SweepResult> {
  if (targets.length === 0) throw new SweepError('Select at least one account.', 'preparing')
  const rpc = getRpc(rpcUrl)
  onPhase('preparing')
  await assertCluster(rpc, clusterKind)
  const batches = planSweepBatches(targets)
  const [{ value: latestBlockhash }, { value: balanceBefore }] = await Promise.all([
    rpc.getLatestBlockhash({ commitment: 'confirmed' }).send(),
    rpc.getBalance(address(owner), { commitment: 'confirmed' }).send(),
  ])
  const txs = buildSweepTransactions(batches, owner, latestBlockhash)
  const fees = BigInt(txs.length) * BASE_FEE_LAMPORTS
  if (balanceBefore < fees) {
    throw new SweepError(`Your wallet needs at least ${formatSol(fees)} to pay the network fee.`, 'preparing')
  }

  onPhase('simulating')
  for (let i = 0; i < txs.length; i++) await simulate(rpc, txs[i], batches[i], label)

  onPhase('signing')
  const signed = decodeSigned(await signTransactions(txs), txs.length, owner)

  onPhase('sending')
  const submitted = await submitSigned(rpc, signed)
  const results: SweepBatchResult[] = submitted.map((r, i) => ({
    error: r.error,
    index: i,
    signature: r.signature,
    status: r.signature ? 'confirmed' : 'failed',
    targets: batches[i],
  }))
  const sent = submitted.map((r) => r.signature).filter((x): x is Signature => x !== null)

  onPhase('confirming')
  const statuses = sent.length ? await confirmAll(rpc, sent, latestBlockhash.lastValidBlockHeight) : new Map()
  for (const r of results) {
    if (!r.signature) continue
    const s = statuses.get(r.signature)
    if (!s?.ok) {
      r.status = 'failed'
      r.error = s?.error ?? 'Unknown error'
    }
  }
  const { value: balanceAfter } = await rpc.getBalance(address(owner), { commitment: 'confirmed' }).send()
  return { balanceAfter, balanceBefore, batches: results }
}
