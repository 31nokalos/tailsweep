import {
  address,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  getTransactionCodec,
  type Signature,
  type Transaction,
} from '@solana/kit'

import { type AppRpc, getRpc } from '@/data/rpc'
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

async function simulate(rpc: AppRpc, tx: Transaction, batch: readonly SweepTarget[], label: (t: SweepTarget) => string) {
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
    const ti = instructionIndex === null ? null : targetIndexForInstruction(instructionCounts(batch), instructionIndex)
    const who = ti !== null ? `${label(batch[ti])}: ` : ''
    throw new SweepError(`Simulation failed – ${who}${message}. Nothing was signed.`, 'simulating')
  }
}

/** Polls signature statuses until every signature is confirmed/failed or the blockhash expires. */
async function confirmAll(rpc: AppRpc, signatures: Signature[], lastValidBlockHeight: bigint) {
  const final = new Map<string, { ok: boolean; error?: string }>()
  let expired = false
  for (;;) {
    const pending = signatures.filter((s) => !final.has(s))
    if (pending.length === 0) return final
    const { value } = await rpc.getSignatureStatuses(pending).send()
    value.forEach((status, i) => {
      if (!status) return
      if (status.err) final.set(pending[i], { ok: false, error: describeInstructionError(status.err).message })
      else if (status.confirmationStatus === 'confirmed' || status.confirmationStatus === 'finalized') final.set(pending[i], { ok: true })
    })
    if (signatures.every((s) => final.has(s))) return final
    if (expired) {
      for (const s of signatures) if (!final.has(s)) final.set(s, { ok: false, error: 'Not confirmed before the blockhash expired' })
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
  label,
  onPhase,
  owner,
  rpcUrl,
  signTransactions,
  targets,
}: {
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
  const signedRaw = await signTransactions(txs)
  if (!Array.isArray(signedRaw) || signedRaw.length !== txs.length) {
    throw new SweepError('The wallet returned an unexpected number of signed transactions.', 'signing')
  }
  const codec = getTransactionCodec()
  const signed = signedRaw.map((t) => codec.decode(codec.encode(t)))

  onPhase('sending')
  const results: SweepBatchResult[] = []
  const sent: Signature[] = []
  for (let i = 0; i < signed.length; i++) {
    const tx = signed[i]
    try {
      if (!tx.signatures[address(owner)]) throw new Error('Wallet did not sign this transaction')
      const signature = getSignatureFromTransaction(tx as Parameters<typeof getSignatureFromTransaction>[0])
      await rpc
        .sendTransaction(getBase64EncodedWireTransaction(tx), { encoding: 'base64', preflightCommitment: 'confirmed' })
        .send()
      sent.push(signature)
      results.push({ index: i, signature, status: 'confirmed', targets: batches[i] })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      results.push({ error: msg.slice(0, 200), index: i, signature: null, status: 'failed', targets: batches[i] })
    }
  }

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
