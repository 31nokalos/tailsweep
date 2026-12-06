export type ClusterKind = 'mainnet' | 'devnet' | 'testnet' | 'localnet'

export function clusterKindFromId(id: string): ClusterKind {
  if (id.includes('mainnet')) return 'mainnet'
  if (id.includes('testnet')) return 'testnet'
  if (id.includes('localnet')) return 'localnet'
  return 'devnet'
}

function explorerQuery(kind: ClusterKind, rpcUrl?: string) {
  if (kind === 'mainnet') return ''
  if (kind === 'localnet') return `?cluster=custom&customUrl=${encodeURIComponent(rpcUrl || 'http://localhost:8899')}`
  return `?cluster=${kind}`
}

/** Solana Explorer link (supports devnet/testnet/custom localnet via the `cluster` param). */
export function explorerUrl(kind: ClusterKind, path: `tx/${string}` | `address/${string}`, rpcUrl?: string) {
  return `https://explorer.solana.com/${path}${explorerQuery(kind, rpcUrl)}`
}

/** Solscan link; Solscan has no localnet, so fall back to Solana Explorer there. */
export function solscanUrl(
  kind: ClusterKind,
  path: `tx/${string}` | `account/${string}` | `token/${string}`,
  rpcUrl?: string,
) {
  if (kind === 'localnet')
    return explorerUrl(kind, path.replace(/^(account|token)\//, 'address/') as `address/${string}`, rpcUrl)
  return `https://solscan.io/${path}${kind === 'mainnet' ? '' : `?cluster=${kind}`}`
}
