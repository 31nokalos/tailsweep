import { formatAmount, formatValue, formatPct, formatSol, formatTinyDecimal, formatUsd, shortAddress } from '../format'

describe('formatUsd', () => {
  it('formats ranges', () => {
    expect(formatUsd(1234567.8)).toBe('$1,234,568')
    expect(formatUsd(12.345)).toBe('$12.35')
    expect(formatUsd(0.4821)).toBe('$0.4821')
    expect(formatUsd(0.05)).toBe('$0.05')
    expect(formatUsd(0)).toBe('$0.00')
    expect(formatUsd(null)).toBe('—')
    expect(formatUsd(1_270_000, { compact: true })).toBe('$1.27M')
  })
  it('uses subscript zeros for tiny prices', () => {
    expect(formatUsd(0.000001762)).toBe('$0.0₅1762')
    expect(formatTinyDecimal(0.00123)).toBe('0.00123')
  })
})

describe('other formatters', () => {
  it('formatAmount', () => {
    expect(formatAmount(0)).toBe('0')
    expect(formatAmount(1234.5)).toBe('1,235')
    expect(formatAmount(12.5)).toBe('12.50')
    expect(formatAmount(3)).toBe('3')
    expect(formatAmount(2_500_000)).toBe('2.50M')
  })
  it('formatPct', () => {
    expect(formatPct(5.123, { sign: true })).toBe('+5.12%')
    expect(formatPct(-12.34)).toBe('-12.3%')
    expect(formatPct(null)).toBe('—')
  })
  it('formatSol', () => {
    expect(formatSol(2039280n)).toBe('0.002 SOL')
    expect(formatSol(16314240n)).toBe('0.0163 SOL')
    expect(formatSol(0n)).toBe('0 SOL')
  })
  it('shortAddress', () => expect(shortAddress('86xCnPeV69n6t3DnyGvkKobf9FdN2H9oiVDdaMpo2MMY')).toBe('86xC…2MMY'))
})

describe('formatValue', () => {
  it('shows cents for position values', () => {
    expect(formatValue(0.9222)).toBe('$0.92')
    expect(formatValue(12.345)).toBe('$12.35')
    expect(formatValue(0.004)).toBe('$0.004')
    expect(formatValue(null)).toBe('—')
  })
})
