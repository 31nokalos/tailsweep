import { describeInstructionError, targetIndexForInstruction } from '../tx-errors'

describe('tx error helpers', () => {
  it('maps token custom errors', () => {
    expect(describeInstructionError({ InstructionError: [3, { Custom: 17 }] })).toEqual({
      instructionIndex: 3,
      message: 'Account is frozen',
    })
    expect(describeInstructionError({ InstructionError: [0n, 'InvalidAccountData'] })).toEqual({
      instructionIndex: 0,
      message: 'Invalid Account Data',
    })
    expect(describeInstructionError('AccountNotFound').message).toBe('Account Not Found')
  })
  it('finds the token account behind an instruction index', () => {
    // target 0: burn+close (2), target 1: close only (1), target 2: burn+close (2)
    expect(targetIndexForInstruction([2, 1, 2], 0)).toBe(0)
    expect(targetIndexForInstruction([2, 1, 2], 2)).toBe(1)
    expect(targetIndexForInstruction([2, 1, 2], 4)).toBe(2)
    expect(targetIndexForInstruction([2, 1, 2], 5)).toBeNull()
  })
})
