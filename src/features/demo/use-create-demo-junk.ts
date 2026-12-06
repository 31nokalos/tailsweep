import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { address, type Signature } from '@solana/kit'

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

/** Mints throw-away demo tokens into the connected wallet (devnet / localnet only). */
export function useCreateDemoJunk(subject: Subject | null) {
  const { signTransactions } = useMobileWallet()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      if (!subject) throw new Error('Connect a wallet first.')
      if (subject.clusterKind === 'mainnet') throw new Error('Demo tokens are only available on devnet or localnet.')
      const rpc = getRpc(subject.rpcUrl)
      await assertCluster(rpc, subject.clusterKind)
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
      return { failed: txs.length - ok, ok }
    },
    onSettled: () => {
      if (!subject) return
      void queryClient.invalidateQueries({ queryKey: tokenAccountsKey(subject) })
      void queryClient.invalidateQueries({ queryKey: ['sol-balance', subject.rpcUrl, subject.owner] })
    },
  })
}
