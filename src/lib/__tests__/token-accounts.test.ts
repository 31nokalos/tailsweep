import { parseTokenAccount } from '../token-accounts'
import { TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from '../types'

const entry = (info: Record<string, unknown>, lamports = 2039280) => ({
  pubkey: 'Acc1111111111111111111111111111111111111111',
  account: { lamports, data: { program: 'spl-token', parsed: { type: 'account', info } } },
})

describe('parseTokenAccount', () => {
  it('parses a classic SPL token account', () => {
    const a = parseTokenAccount(
      entry({
        isNative: false,
        mint: 'MintA',
        owner: 'Owner',
        state: 'initialized',
        tokenAmount: { amount: '100000000000000', decimals: 6, uiAmount: 100000000, uiAmountString: '100000000' },
      }),
      TOKEN_PROGRAM,
    )!
    expect(a.program).toBe('token')
    expect(a.amountRaw).toBe(100000000000000n)
    expect(a.uiAmount).toBe(100000000)
    expect(a.lamports).toBe(2039280n)
    expect(a.withheldAmount).toBe(0n)
  })
  it('detects Token-2022 and withheld transfer fees', () => {
    const a = parseTokenAccount(
      entry({
        mint: 'MintB',
        owner: 'Owner',
        state: 'initialized',
        tokenAmount: { amount: '0', decimals: 9, uiAmount: 0, uiAmountString: '0' },
        extensions: [
          { extension: 'immutableOwner' },
          { extension: 'transferFeeAmount', state: { withheldAmount: 42 } },
        ],
      }),
      TOKEN_2022_PROGRAM,
    )!
    expect(a.program).toBe('token-2022')
    expect(a.withheldAmount).toBe(42n)
  })
  it('flags wrapped SOL and close authority', () => {
    const a = parseTokenAccount(
      entry({
        isNative: true,
        mint: 'So11111111111111111111111111111111111111112',
        owner: 'Owner',
        state: 'initialized',
        closeAuthority: 'Someone',
        tokenAmount: { amount: '5', decimals: 9, uiAmount: 5e-9, uiAmountString: '0.000000005' },
      }),
      TOKEN_PROGRAM,
    )!
    expect(a.isNative).toBe(true)
    expect(a.closeAuthority).toBe('Someone')
  })
  it('ignores non-account data', () => {
    expect(
      parseTokenAccount({ pubkey: 'x', account: { data: { parsed: { type: 'mint', info: {} } } } }, TOKEN_PROGRAM),
    ).toBeNull()
    expect(parseTokenAccount({}, TOKEN_PROGRAM)).toBeNull()
  })
})
