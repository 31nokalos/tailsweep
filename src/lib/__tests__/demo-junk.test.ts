import { getBase58Decoder } from '@solana/kit'

import { buildDemoJunkTransactions, demoJunkCost } from '../demo-junk'
import { transactionSize, TX_SIZE_LIMIT } from '../sweep'

const addr = (i: number) => {
  const b = new Uint8Array(32)
  b[0] = i
  b[31] = 9
  return getBase58Decoder().decode(b)
}

describe('demo junk builder', () => {
  it('builds partially-signed txs that fit the packet limit, owner slot left for the wallet', async () => {
    const owner = addr(7)
    const txs = await buildDemoJunkTransactions({
      latestBlockhash: { blockhash: addr(3), lastValidBlockHeight: 10n },
      owner,
      random: () => 0.5,
    })
    expect(txs).toHaveLength(4) // 8 tokens, 2 per tx
    for (const tx of txs) {
      expect(transactionSize(tx)).toBeLessThanOrEqual(TX_SIZE_LIMIT)
      const sigs = Object.entries(tx.signatures)
      expect(sigs[0][0]).toBe(owner) // fee payer first
      expect(sigs[0][1]).toBeNull()
      expect(sigs.slice(1).every(([, s]) => s !== null)).toBe(true) // mint keypairs signed
    }
  })
  it('estimates cost and what a sweep gives back', () => {
    const c = demoJunkCost(5, 3)
    expect(c.reclaimable).toBe(8n * 2_039_280n)
    expect(c.lamports).toBeGreaterThan(c.reclaimable)
  })
})
