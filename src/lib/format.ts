const SUBSCRIPT = '₀₁₂₃₄₅₆₇₈₉'

function withCommas(intPart: string) {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

function fixed(n: number, digits: number) {
  const [i, f] = n.toFixed(digits).split('.')
  return f !== undefined ? `${withCommas(i)}.${f}` : withCommas(i)
}

/** $1,234 · $12.34 · $0.4821 · $0.0₅1762 (subscript = number of zeros after the point). */
export function formatUsd(value: number | null | undefined, opts: { compact?: boolean } = {}): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  const sign = value < 0 ? '-' : ''
  const v = Math.abs(value)
  if (opts.compact && v >= 1_000) return `${sign}$${formatCompact(v)}`
  if (v === 0) return '$0.00'
  if (v >= 1_000) return `${sign}$${fixed(v, 0)}`
  if (v >= 1) return `${sign}$${fixed(v, 2)}`
  if (v >= 0.01) return `${sign}$${v.toFixed(4).replace(/0+$/, '').replace(/\.$/, '.00')}`
  return `${sign}$${formatTinyDecimal(v)}`
}

/** Position / portfolio values: cents between $0.01 and $1 ($0.92); otherwise like formatUsd. */
export function formatValue(value: number | null | undefined, opts: { compact?: boolean } = {}): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  const v = Math.abs(value)
  if (v >= 0.01 && v < 1) return `${value < 0 ? '-' : ''}$${v.toFixed(2)}`
  return formatUsd(value, opts)
}

/** 0.0000017620 → "0.0₅1762" */
export function formatTinyDecimal(v: number, significant = 4): string {
  if (v >= 0.01 || v <= 0) return v.toPrecision(significant)
  let zeros = Math.ceil(-Math.log10(v)) - 1 // zeros right after the decimal point
  let scaled = Math.round(v * 10 ** (zeros + significant))
  if (scaled >= 10 ** significant) {
    // rounding carried into a new digit (e.g. 0.0000099999 → 0.00001)
    zeros -= 1
    scaled = Math.round(scaled / 10)
  }
  const digits = scaled.toString().replace(/0+$/, '') || '0'
  if (zeros < 3) return `0.${'0'.repeat(zeros)}${digits}`
  const sub = String(zeros)
    .split('')
    .map((d) => SUBSCRIPT[Number(d)])
    .join('')
  return `0.0${sub}${digits}`
}

export function formatCompact(v: number): string {
  const abs = Math.abs(v)
  const units: [number, string][] = [
    [1e12, 'T'],
    [1e9, 'B'],
    [1e6, 'M'],
    [1e3, 'K'],
  ]
  for (const [n, s] of units) {
    if (abs >= n) {
      const x = v / n
      return `${x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2)}${s}`
    }
  }
  return v >= 100 ? v.toFixed(0) : v >= 1 ? v.toFixed(2) : String(Number(v.toPrecision(3)))
}

/** Token balance for display: 12,345.67 · 1.23M · 0.000123 */
export function formatAmount(v: number): string {
  if (!Number.isFinite(v)) return '—'
  if (v === 0) return '0'
  const abs = Math.abs(v)
  if (abs >= 1e6) return formatCompact(v)
  if (abs >= 1000) return fixed(v, 0)
  if (abs >= 1) return fixed(v, 2).replace(/\.00$/, '')
  if (abs >= 0.0001) return String(Number(v.toPrecision(4)))
  return formatTinyDecimal(abs)
}

export function formatPct(v: number | null | undefined, opts: { sign?: boolean; digits?: number } = {}): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—'
  const digits = opts.digits ?? (Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2)
  const s = v.toFixed(digits)
  return `${opts.sign && v > 0 ? '+' : ''}${s}%`
}

export const LAMPORTS_PER_SOL = 1_000_000_000

export function lamportsToSol(lamports: bigint | number): number {
  return Number(lamports) / LAMPORTS_PER_SOL
}

export function formatSol(lamports: bigint | number, maxDigits = 4): string {
  const sol = lamportsToSol(lamports)
  if (sol === 0) return '0 SOL'
  if (sol < 10 ** -maxDigits) return `${formatTinyDecimal(sol)} SOL`
  return `${Number(sol.toFixed(maxDigits)).toLocaleString('en-US', { maximumFractionDigits: maxDigits })} SOL`
}

export function shortAddress(address: string, chars = 4): string {
  return address.length > chars * 2 + 3 ? `${address.slice(0, chars)}…${address.slice(-chars)}` : address
}
