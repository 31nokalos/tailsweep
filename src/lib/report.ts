/**
 * "Signed wallet health report": a compact, human-readable statement the wallet owner signs with
 * Mobile Wallet Adapter `signMessages`. Needs no SOL, proves control of the wallet, and freezes a
 * snapshot of the CoinGecko-based analysis.
 */
import { formatSol } from './format'
import { type Grade, GRADE_ORDER, scoreLabel } from './grading'

export interface ReportInput {
  owner: string
  network: string
  timestamp: Date
  score: number
  counts: Record<Grade, number>
  totalValueUsd: number
  reclaimLamports: bigint
  reclaimAccounts: number
}

function usd(v: number) {
  const digits = v >= 100 ? 0 : 2
  return `$${v.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits })}`
}

export function buildHealthReport(r: ReportInput): string {
  const total = GRADE_ORDER.reduce((s, g) => s + r.counts[g], 0)
  const unchecked = r.counts.unchecked ? `, unchecked ${r.counts.unchecked}` : ''
  return [
    'TailSweep wallet health report',
    `Wallet: ${r.owner}`,
    `Network: ${r.network}`,
    `Time: ${r.timestamp.toISOString().replace(/\.\d{3}Z$/, 'Z')}`,
    `Health score: ${r.score}/100 (${scoreLabel(r.score)})`,
    `Token accounts: ${total} (healthy ${r.counts.healthy}, thin ${r.counts.thin}, dust ${r.counts.dust}, dead ${r.counts.dead}, empty ${r.counts.empty}${unchecked})`,
    `Token value: ${usd(r.totalValueUsd)}`,
    `Reclaimable rent: ${formatSol(r.reclaimLamports)} from ${r.reclaimAccounts} accounts`,
    'Data provided by CoinGecko (coingecko.com)',
    'Signed by the wallet owner. This is not a transaction.',
  ].join('\n')
}

/**
 * MWA wallets return either the 64-byte signature or the message with the signature appended.
 * Returns the 64-byte Ed25519 signature in both cases.
 */
export function extractSignature(message: Uint8Array, signed: Uint8Array): Uint8Array {
  if (signed.length === 64) return signed
  if (signed.length === message.length + 64) return signed.slice(message.length)
  if (signed.length > 64) return signed.slice(signed.length - 64)
  throw new Error('The wallet returned an invalid signature.')
}
