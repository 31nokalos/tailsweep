import * as Linking from 'expo-linking'

import type { Subject } from '@/features/portfolio/subject'
import { formatSol } from '@/lib/format'
import { Banner } from '@/ui/primitives'

export const FAUCET_URL = 'https://faucet.solana.com'
/** Enough for a few sweep transactions; below this we explain where to get test SOL. */
export const LOW_SOL_LAMPORTS = 1_000_000n // 0.001 SOL

/** Friendly "you have no test SOL" state instead of failing later inside a transaction. */
export function LowSolBanner({ subject, balance }: { subject: Subject; balance: bigint | undefined }) {
  if (subject.mode !== 'wallet' || balance === undefined || balance >= LOW_SOL_LAMPORTS) return null
  if (subject.clusterKind === 'mainnet') {
    return (
      <Banner
        message={`Balance ${formatSol(balance)}. Sweeping needs a tiny network fee (≈ 0.000005 SOL per transaction). You can still sign a health report.`}
        title="Not enough SOL for fees"
        tone="warning"
      />
    )
  }
  return (
    <Banner
      actionLabel="Get free devnet SOL at faucet.solana.com"
      message={`This wallet has ${formatSol(balance)} on ${subject.clusterLabel}. Creating demo tokens needs ≈ 0.03 test SOL and sweeping a tiny fee. Signing a health report below works without any SOL.`}
      onAction={() => void Linking.openURL(FAUCET_URL)}
      title={`No test SOL on ${subject.clusterLabel} yet`}
      tone="info"
    />
  )
}
