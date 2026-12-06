import type { Grade } from '@/lib/grading'
import type { ExitRating } from '@/lib/price-impact'

export const colors = {
  bg: '#070D0B',
  surface: '#0E1815',
  surface2: '#13211C',
  border: '#1C2E27',
  text: '#ECF7F2',
  muted: '#8AA399',
  faint: '#5D7469',
  accent: '#10B981',
  accentSoft: '#34D399',
  warning: '#FBBF24',
  danger: '#F87171',
  up: '#34D399',
  down: '#F87171',
} as const

export interface GradeMeta {
  label: string
  color: string
  description: string
}

export const GRADE_META: Record<Grade, GradeMeta> = {
  healthy: { label: 'Healthy', color: '#34D399', description: '≥ $10k 24h volume and ≥ $50k liquidity' },
  thin: { label: 'Thin', color: '#FBBF24', description: 'Has a price, but low volume or liquidity' },
  dust: { label: 'Dust', color: '#FB923C', description: 'Position worth less than $0.50' },
  dead: { label: 'Dead / unknown', color: '#F87171', description: 'No CoinGecko market, or zero 24h volume' },
  unchecked: { label: 'Unchecked', color: '#94A3B8', description: 'Market data not loaded – never auto-selected' },
  empty: { label: 'Empty', color: '#60A5FA', description: 'Zero balance – closing just returns the rent' },
}

export const EXIT_META: Record<ExitRating, { label: string; color: string; blurb: string }> = {
  easy: { label: 'Easy exit', color: '#34D399', blurb: 'The top pool can absorb your whole position.' },
  moderate: {
    label: 'Some slippage',
    color: '#FBBF24',
    blurb: 'Selling everything at once moves the price noticeably.',
  },
  hard: {
    label: 'Hard exit',
    color: '#FB923C',
    blurb: 'Your position is large relative to the pool – sell in pieces.',
  },
  illiquid: { label: 'No real exit', color: '#F87171', blurb: 'There is not enough liquidity to sell this position.' },
}

export function alpha(hex: string, a: number) {
  const v = Math.round(Math.max(0, Math.min(1, a)) * 255)
    .toString(16)
    .padStart(2, '0')
  return `${hex}${v}`
}
