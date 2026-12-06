import type { ClusterKind } from './explorer'

/** Genesis hashes of the public Solana clusters. */
export const GENESIS_HASHES = {
  mainnet: '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d',
  devnet: 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG',
  testnet: '4uhcVJyU9pJkvQyS88uRDiswHXSRkM3J9xaJ6S9mrsr5',
} as const

const NAMES: Record<string, string> = {
  [GENESIS_HASHES.mainnet]: 'mainnet',
  [GENESIS_HASHES.devnet]: 'devnet',
  [GENESIS_HASHES.testnet]: 'testnet',
}

/**
 * The RPC URL of a cluster entry is user-editable, so "Devnet" can point at a mainnet node.
 * Returns why the RPC's genesis hash doesn't match the cluster the app shows, or null if it does.
 */
export function clusterMismatch(kind: ClusterKind, genesisHash: string): string | null {
  const actual = NAMES[genesisHash] ?? null
  if (kind === 'localnet') {
    return actual ? `The Localnet RPC URL points at Solana ${actual}. Fix the RPC URL in Settings.` : null
  }
  if (genesisHash === GENESIS_HASHES[kind]) return null
  return `The ${kind} RPC URL actually points at ${actual ? `Solana ${actual}` : 'a different network'}. Fix the RPC URL in Settings.`
}
