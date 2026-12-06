/** Human-readable messages for SPL Token / Token-2022 custom errors seen when burning & closing. */
const TOKEN_ERRORS: Record<number, string> = {
  0: 'Not rent exempt',
  1: 'Insufficient token balance',
  4: 'Owner does not match',
  5: 'Mint is fixed',
  11: 'Non-native account still holds a balance',
  13: 'Mint mismatch',
  17: 'Account is frozen',
  18: 'Mint decimals mismatch',
}

/** Turns an RPC `InstructionError` into `{ instructionIndex, message }`. */
export function describeInstructionError(err: unknown): { instructionIndex: number | null; message: string } {
  if (err && typeof err === 'object' && 'InstructionError' in err) {
    const [index, detail] = (err as { InstructionError: [number | bigint, unknown] }).InstructionError
    let message: string
    if (detail && typeof detail === 'object' && 'Custom' in detail) {
      const code = Number((detail as { Custom: number | bigint }).Custom)
      message = TOKEN_ERRORS[code] ?? `Token program error ${code}`
    } else {
      message =
        typeof detail === 'string'
          ? detail.replace(/([a-z])([A-Z])/g, '$1 $2')
          : JSON.stringify(detail, (_k, v) => (typeof v === 'bigint' ? Number(v) : v))
    }
    return { instructionIndex: Number(index), message }
  }
  if (typeof err === 'string') return { instructionIndex: null, message: err.replace(/([a-z])([A-Z])/g, '$1 $2') }
  return { instructionIndex: null, message: JSON.stringify(err, (_k, v) => (typeof v === 'bigint' ? Number(v) : v)) }
}

/** Index of the target (token account) an instruction belongs to, given per-target instruction counts. */
export function targetIndexForInstruction(
  instructionCounts: readonly number[],
  instructionIndex: number,
): number | null {
  let acc = 0
  for (let i = 0; i < instructionCounts.length; i++) {
    acc += instructionCounts[i]
    if (instructionIndex < acc) return i
  }
  return null
}
