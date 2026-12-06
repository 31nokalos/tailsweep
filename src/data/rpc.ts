import { createSolanaRpc } from '@solana/kit'

const cache = new Map<string, ReturnType<typeof createSolanaRpc>>()

/** One kit RPC client per URL (wallet cluster or the mainnet RPC used for read-only analysis). */
export function getRpc(url: string) {
  let rpc = cache.get(url)
  if (!rpc) {
    rpc = createSolanaRpc(url)
    cache.set(url, rpc)
  }
  return rpc
}

export type AppRpc = ReturnType<typeof getRpc>
