import { useMobileWallet } from '@wallet-ui/react-native-kit'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { MAINNET_PUBLIC_RPC } from '@/features/cluster/data-access/cluster-store'
import { type ClusterKind, clusterKindFromId } from '@/lib/explorer'

/** Whose tokens we're looking at, and on which network. */
export interface Subject {
  owner: string
  mode: 'wallet' | 'watch'
  clusterKind: ClusterKind
  clusterLabel: string
  rpcUrl: string
}

/** The connected wallet on the app's selected cluster. */
export function useWalletSubject(): Subject | null {
  const { account } = useMobileWallet()
  const { cluster } = useAppCluster()
  if (!account) return null
  return {
    owner: String(account.address),
    mode: 'wallet',
    clusterKind: clusterKindFromId(cluster.id),
    clusterLabel: cluster.label,
    rpcUrl: cluster.url,
  }
}

/** Read-only analysis of any address – always mainnet, where CoinGecko market data lives. */
export function useWatchSubject(owner: string): Subject {
  const { clusters } = useAppCluster()
  const mainnet = clusters.find((c) => c.id === 'solana:mainnet')
  return {
    owner,
    mode: 'watch',
    clusterKind: 'mainnet',
    clusterLabel: 'Mainnet',
    rpcUrl: mainnet?.url || MAINNET_PUBLIC_RPC,
  }
}
