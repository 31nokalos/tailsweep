import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { address, getBase64Encoder, getTransactionCodec, type Signature } from '@solana/kit'

import { getRpc } from '@/data/rpc'
import type { Subject } from '@/features/portfolio/subject'
import { tokenAccountsKey } from '@/features/portfolio/use-portfolio'
import {
  assertCluster,
  confirmAll,
  decodeSigned,
  simulateOrThrow,
  submitSigned,
  SweepError,
} from '@/features/sweep/execute-sweep'
import { buildDemoJunkTransactions, demoJunkCost } from '@/lib/demo-junk'
import { formatSol } from '@/lib/format'
import { requestDemoJunk, type SponsorStatus } from '@/lib/sponsor'

export interface DemoJunkResult {
  ok: number
  failed: number
  /** Created by the devnet sponsor (no wallet approval, no SOL needed). */
  sponsored: boolean
  signature?: string
}

/**
 * Mints throw-away demo tokens into the connected wallet (devnet / localnet only).
 * `sponsored`: the TailSweep devnet sponsor creates them and pays rent + fees (no wallet prompt);
 * otherwise the wallet pays and approves once via Mobile Wallet Adapter.
 */
export function useCreateDemoJunk(
  subject: Subject | null,
  sponsor: { apiBase: string; status: SponsorStatus } | null = null,
) {
  const { signTransactions } = useMobileWallet()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (): Promise<DemoJunkResult> => {
      if (!subject) throw new Error('Connect a wallet first.')
      if (subject.clusterKind === 'mainnet') throw new Error('Demo tokens are only available on devnet or localnet.')
      const rpc = getRpc(subject.rpcUrl)
      await assertCluster(rpc, subject.clusterKind)
      if (sponsor) {
        const { value: latestBlockhash } = await rpc.getLatestBlockhash({ commitment: 'confirmed' }).send()
        // The shared demo mints are created once, by whoever needs them first.
        const { value: mintAccounts } = await rpc
          .getMultipleAccounts(
            sponsor.status.demoMints.map((m) => address(m)),
            { encoding: 'base64' },
          )
          .send()
        const setupMints = sponsor.status.demoMints.length === 0 || mintAccounts.some((a) => !a)
        const encoded = await requestDemoJunk(sponsor.apiBase, subject.owner, latestBlockhash, setupMints)
        const codec = getTransactionCodec()
        const txs = encoded.map((b64) => codec.decode(getBase64Encoder().encode(b64)))
        // Sanity: sponsor-paid and sponsor-signed only – nothing for this wallet to sign.
        for (const tx of txs) {
          const signers = Object.keys(tx.signatures)
          if (signers[0] !== sponsor.status.sponsor || signers.includes(subject.owner))
            throw new Error('Unexpected demo transaction from the sponsor – nothing was sent.')
        }
        const setup = txs.slice(0, -1)
        const junk = txs[txs.length - 1]
        if (setup.length) {
          const sent = await submitSigned(rpc, setup)
          const sigs = sent.map((x) => x.signature).filter((x): x is Signature => x !== null)
          if (sigs.length) await confirmAll(rpc, sigs, latestBlockhash.lastValidBlockHeight)
        }
        const [res] = await submitSigned(rpc, [junk])
        if (!res.signature) throw new Error(res.error ?? 'Sending the demo transaction failed')
        const statuses = await confirmAll(rpc, [res.signature], latestBlockhash.lastValidBlockHeight)
        const st = statuses.get(res.signature)
        if (!st?.ok) throw new Error(st?.error ?? 'Demo tokens failed to confirm')
        return { failed: 0, ok: 1, signature: res.signature, sponsored: true }
      }
      const [{ value: latestBlockhash }, { value: balance }] = await Promise.all([
        rpc.getLatestBlockhash({ commitment: 'confirmed' }).send(),
        rpc.getBalance(address(subject.owner), { commitment: 'confirmed' }).send(),
      ])
      const cost = demoJunkCost()
      if (balance < cost.lamports) {
        throw new SweepError(
          `Needs about ${formatSol(cost.lamports)} on ${subject.clusterLabel}. Get free devnet SOL at faucet.solana.com, then try again.`,
          'preparing',
        )
      }
      const txs = await buildDemoJunkTransactions({ latestBlockhash, owner: subject.owner })
      await simulateOrThrow(rpc, txs[0])
      const signed = decodeSigned(await signTransactions(txs), txs.length, subject.owner)
      const submitted = await submitSigned(rpc, signed)
      const sigs = submitted.map((s) => s.signature).filter((s): s is Signature => s !== null)
      const statuses = await confirmAll(rpc, sigs, latestBlockhash.lastValidBlockHeight)
      const ok = sigs.filter((s) => statuses.get(s)?.ok).length
      if (ok === 0) throw new Error(submitted.find((s) => s.error)?.error ?? 'Transactions failed to confirm')
      return { failed: txs.length - ok, ok, sponsored: false }
    },
    onSettled: () => {
      if (!subject) return
      void queryClient.invalidateQueries({ queryKey: tokenAccountsKey(subject) })
      void queryClient.invalidateQueries({ queryKey: ['sol-balance', subject.rpcUrl] })
    },
  })
}
