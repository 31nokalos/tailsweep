import { cleanName, displayTokenName, maskProfanity, truncate } from '../token-names'

describe('token names', () => {
  it('masks profanity in untrusted names', () => {
    expect(maskProfanity('brohowtheFUCKDOBITCOINSWORK')).toBe('brohowtheF••KDOBITCOINSWORK')
    expect(maskProfanity('Sh1t')).toBe('Sh1t') // digits aren't letters; kept simple on purpose
    expect(maskProfanity('Classic Bonk')).toBe('Classic Bonk')
  })
  it('truncates by code points', () => {
    expect(truncate('abcdef', 4)).toBe('abc…')
    expect(truncate('🧲🧲🧲', 5)).toBe('🧲🧲🧲')
  })
  it('strips zero-width and control characters', () => expect(cleanName('US​DC\n  coin')).toBe('USDC coin'))
  it('marks tokens without a CoinGecko coin id as unverified', () => {
    const d = displayTokenName({
      symbol: 'bro',
      name: 'brohowtheFUCKDOBITCOINSWORK',
      coingeckoCoinId: null,
      fallbackSymbol: 'Ab…cd',
    })
    expect(d.verified).toBe(false)
    expect(d.name).toBe('brohowtheF••KDOBITCOINSWO…')
    const v = displayTokenName({ symbol: 'Bonk', name: 'Bonk', coingeckoCoinId: 'bonk', fallbackSymbol: 'x' })
    expect(v).toEqual({ name: 'Bonk', symbol: 'Bonk', verified: true })
  })
  it('falls back to the short mint', () =>
    expect(displayTokenName({ symbol: null, name: null, coingeckoCoinId: null, fallbackSymbol: 'Ab…cd' })).toEqual({
      name: 'Unknown token',
      symbol: 'Ab…cd',
      verified: false,
    }))
})
