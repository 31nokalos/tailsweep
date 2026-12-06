import {
  address,
  getBase64EncodedWireTransaction,
  getBase64Encoder,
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
  /** Fees were paid by the devnet sponsor (address), not the wallet. */
  sponsoredBy: string | null
  balanceBefore: bigint
  balanceAfter: bigint
  /** Accounts dropped before signing because simulation showed they can't be burned/closed. */
  skipped: SweepSkipped[]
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

/**
 * Devnet fee sponsorship: the sponsor is only the fee payer. Each wallet-signed transaction goes to the
 * TailSweep proxy, which re-validates it and adds the fee-payer signature; the app then checks the
 * co-signed transaction is byte-for-byte the message the wallet signed and submits it itself.
 */
export interface SweepSponsor {
  address: string
  cosign: (transactionBase64: string) => Promise<string>
}

const bytesEqual = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i])

/** Checks the sponsor only added its own signature – same message, same owner signature. */
export function verifyCosigned(original: Transaction, cosignedBase64: string, sponsor: string, owner: string) {
  const codec = getTransactionCodec()
  const back = codec.decode(getBase64Encoder().encode(cosignedBase64))
  if (!bytesEqual(new Uint8Array(back.messageBytes), new Uint8Array(original.messageBytes)))
    throw new Error('The sponsor returned a different transaction – not sent.')
  const ownerSig = back.signatures[address(owner)]
  const origSig = original.signatures[address(owner)]
  if (!ownerSig || !origSig || !bytesEqual(new Uint8Array(ownerSig), new Uint8Array(origSig)))
    throw new Error('The sponsor changed the wallet signature – not sent.')
  if (!back.signatures[address(sponsor)]) throw new Error('The sponsor did not sign – not sent.')
  return back
}

/** Same contract as submitSigned: co-sign through the sponsor, verify, submit via the app's RPC. */
export async function submitSponsored(rpc: AppRpc, sponsor: SweepSponsor, signed: Transaction[], owner: string) {
  const out: { signature: Signature | null; error?: string }[] = []
  for (const tx of signed) {
    try {
      const cosigned = verifyCosigned(
        tx,
        await sponsor.cosign(getBase64EncodedWireTransaction(tx)),
        sponsor.address,
        owner,
      )
      const [submitted] = await submitSigned(rpc, [cosigned])
      out.push(submitted)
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

/** Simulates one sweep batch; on failure returns the offending account's index (if attributable) and why. */
async function simulateBatch(
  rpc: AppRpc,
  tx: Transaction,
  batch: readonly SweepTarget[],
): Promise<{ targetIndex: number | null; message: string } | null> {
  const sim = await rpc
    .simulateTransaction(getBase64EncodedWireTransaction(tx), {
      commitment: 'confirmed',
      encoding: 'base64',
      replaceRecentBlockhash: true,
      sigVerify: false,
    })
    .send()
  if (!sim.value.err) return null
  const { instructionIndex, message } = describeInstructionError(sim.value.err)
  const targetIndex =
    instructionIndex === null ? null : targetIndexForInstruction(instructionCounts(batch), instructionIndex)
  return { message, targetIndex }
}

export interface SweepSkipped {
  target: SweepTarget
  label: string
  reason: string
}

/**
 * Pre-flight every batch. An account the chain refuses to burn/close (e.g. frozen since the list was
 * loaded) is dropped and its batch re-simulated without it, so one bad account doesn't block the rest.
 * Failures that can't be pinned on a single account still abort before anything is signed.
 */
export async function simulateAndPrune({
  batches,
  build,
  label,
  rpc,
}: {
  batches: readonly SweepTarget[][]
  build: (batch: SweepTarget[]) => Transaction
  label: (t: SweepTarget) => string
  rpc: AppRpc
}): Promise<{ batches: SweepTarget[][]; skipped: SweepSkipped[] }> {
  const kept: SweepTarget[][] = []
  const skipped: SweepSkipped[] = []
  for (const original of batches) {
    let batch = [...original]
    while (batch.length > 0) {
      const failure = await simulateBatch(rpc, build(batch), batch)
      if (!failure) {
        kept.push(batch)
        break
      }
      if (failure.targetIndex === null) {
        throw new SweepError(`Simulation failed – ${failure.message}. Nothing was signed.`, 'simulating')
      }
      const bad = batch[failure.targetIndex]
      skipped.push({ label: label(bad), reason: failure.message, target: bad })
      batch = batch.filter((_, i) => i !== failure.targetIndex)
    }
  }
  if (kept.length === 0) {
    const why = skipped.map((s) => `${s.label}: ${s.reason}`).join('; ')
    throw new SweepError(`None of the selected accounts can be swept (${why}). Nothing was signed.`, 'simulating')
  }
  return { batches: kept, skipped }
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
  protectedMints,
  rpcUrl,
  signTransactions,
  sponsor,
  targets,
}: {
  clusterKind: ClusterKind
  label: (t: SweepTarget) => string
  onPhase: (phase: SweepPhase) => void
  owner: string
  /** Extra never-burn mints (the wallet's Seeker Genesis Tokens), on top of the hard-coded list. */
  protectedMints?: ReadonlySet<string>
  rpcUrl: string
  signTransactions: (txs: Transaction[]) => Promise<Transaction[]>
  /** Devnet/localnet only: pay fees through the TailSweep sponsor. Ignored on mainnet. */
  sponsor?: SweepSponsor | null
  targets: SweepTarget[]
}): Promise<SweepResult> {
  if (targets.length === 0) throw new SweepError('Select at least one account.', 'preparing')
  // Mainnet is always user-paid, whatever the caller passes.
  const feeSponsor = clusterKind === 'devnet' || clusterKind === 'localnet' ? (sponsor ?? null) : null
  const rpc = getRpc(rpcUrl)
  onPhase('preparing')
  await assertCluster(rpc, clusterKind)
  const [{ value: latestBlockhash }, { value: balanceBefore }] = await Promise.all([
    rpc.getLatestBlockhash({ commitment: 'confirmed' }).send(),
    rpc.getBalance(address(owner), { commitment: 'confirmed' }).send(),
  ])
  const build = (batch: SweepTarget[]) =>
    buildSweepTransactions([batch], owner, latestBlockhash, protectedMints, feeSponsor?.address)[0]
  // Builds every batch once up front so a protected token aborts before any RPC simulation.
  const planned = planSweepBatches(targets)
  try {
    planned.forEach(build)
  } catch (e) {
    throw new SweepError(`${e instanceof Error ? e.message : String(e)} Nothing was signed.`, 'preparing')
  }

  onPhase('simulating')
  const { batches, skipped } = await simulateAndPrune({ batches: planned, build, label, rpc })
  const txs = batches.map(build)
  const fees = BigInt(txs.length) * BASE_FEE_LAMPORTS
  if (!feeSponsor && balanceBefore < fees) {
    throw new SweepError(`Your wallet needs at least ${formatSol(fees)} to pay the network fee.`, 'preparing')
  }

  onPhase('signing')
  const signed = decodeSigned(await signTransactions(txs), txs.length, owner)

  onPhase('sending')
  const submitted = feeSponsor ? await submitSponsored(rpc, feeSponsor, signed, owner) : await submitSigned(rpc, signed)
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
  return { balanceAfter, balanceBefore, batches: results, skipped, sponsoredBy: feeSponsor?.address ?? null }
}
