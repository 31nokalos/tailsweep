/**
 * Devnet fee sponsorship – the strict, pure part.
 *
 * The sponsor co-signs a sweep transaction ONLY as fee payer. Everything here is a whitelist:
 * a transaction is accepted only if it is exactly
 *   [ComputeBudget (optional, capped)] + Token/Token-2022 Burn/BurnChecked + CloseAccount
 * where every token instruction is authorised by the user (second signer), every closed
 * account's rent goes back to the user, the sponsor (fee payer) appears in NO instruction,
 * and the user has already signed the exact message bytes.
 *
 * The wire format is parsed by hand (legacy + v0 without lookup tables) so nothing the decoder
 * silently tolerates (trailing bytes, lookup tables, v1 messages) can slip through.
 */
import {
  type Address,
  getAddressDecoder,
  getPublicKeyFromAddress,
  type SignatureBytes,
  verifySignature,
} from '@solana/kit'

export const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
export const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
export const COMPUTE_BUDGET_PROGRAM = 'ComputeBudget111111111111111111111111111111'

export const PACKET_LIMIT = 1232
/** Matches the app's MAX_ACCOUNTS_PER_TX (8) × burn+close, plus two compute-budget instructions. */
export const MAX_INSTRUCTIONS = 18
export const MAX_CU_LIMIT = 1_400_000
/** Priority fee cap: price ≤ 10,000 µ-lamports/CU → at most 14,000 lamports even at the max CU limit. */
export const MAX_CU_PRICE_MICROLAMPORTS = 10_000n
export const LAMPORTS_PER_SIGNATURE = 5_000n
/** Default compute budget the runtime assumes per non-compute-budget instruction. */
const DEFAULT_CU_PER_IX = 200_000n

const IX_BURN = 8
const IX_CLOSE_ACCOUNT = 9
const IX_BURN_CHECKED = 15
const CB_SET_LIMIT = 2
const CB_SET_PRICE = 3

export interface ParsedInstruction {
  programIndex: number
  accounts: number[]
  data: Uint8Array
}

export interface ParsedTransaction {
  signatures: Uint8Array[]
  messageBytes: Uint8Array
  version: 'legacy' | 0
  numSigners: number
  numReadonlySigners: number
  numReadonlyUnsigned: number
  accountKeys: Address[]
  recentBlockhash: Uint8Array
  instructions: ParsedInstruction[]
}

export class RejectError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RejectError'
  }
}

function reject(reason: string): never {
  throw new RejectError(reason)
}

class Reader {
  pos = 0
  constructor(readonly bytes: Uint8Array) {}
  u8(): number {
    if (this.pos >= this.bytes.length) reject('truncated transaction')
    return this.bytes[this.pos++]
  }
  take(n: number): Uint8Array {
    if (n < 0 || this.pos + n > this.bytes.length) reject('truncated transaction')
    const out = this.bytes.slice(this.pos, this.pos + n)
    this.pos += n
    return out
  }
  /** Solana "short vec" length (compact-u16), canonical encoding only. */
  shortVec(): number {
    let value = 0
    for (let i = 0; i < 3; i++) {
      const b = this.u8()
      value |= (b & 0x7f) << (7 * i)
      if ((b & 0x80) === 0) {
        if (i > 0 && b === 0) reject('non-canonical length encoding')
        if (value > 0xffff) reject('length out of range')
        return value
      }
      if (i === 2) reject('length out of range')
    }
    return reject('length out of range')
  }
  done() {
    return this.pos === this.bytes.length
  }
}

const addressDecoder = getAddressDecoder()

/** Parses a wire transaction (legacy or v0). Rejects lookup tables, other versions and trailing bytes. */
export function parseWireTransaction(wire: Uint8Array): ParsedTransaction {
  if (wire.length === 0 || wire.length > PACKET_LIMIT) reject('transaction size out of range')
  const r = new Reader(wire)
  const nSigs = r.shortVec()
  if (nSigs < 1 || nSigs > 8) reject('unexpected signature count')
  const signatures: Uint8Array[] = []
  for (let i = 0; i < nSigs; i++) signatures.push(r.take(64))
  const messageStart = r.pos
  let version: 'legacy' | 0 = 'legacy'
  let first = r.u8()
  if (first & 0x80) {
    const v = first & 0x7f
    if (v !== 0) reject(`unsupported transaction version ${v}`)
    version = 0
    first = r.u8()
  }
  const numSigners = first
  const numReadonlySigners = r.u8()
  const numReadonlyUnsigned = r.u8()
  const nKeys = r.shortVec()
  if (nKeys < 1 || nKeys > 64) reject('unexpected account count')
  const accountKeys: Address[] = []
  for (let i = 0; i < nKeys; i++) accountKeys.push(addressDecoder.decode(r.take(32)))
  const recentBlockhash = r.take(32)
  const nIx = r.shortVec()
  const instructions: ParsedInstruction[] = []
  for (let i = 0; i < nIx; i++) {
    const programIndex = r.u8()
    const nAcc = r.shortVec()
    const accounts: number[] = []
    for (let j = 0; j < nAcc; j++) accounts.push(r.u8())
    const dataLen = r.shortVec()
    instructions.push({ accounts, data: r.take(dataLen), programIndex })
  }
  if (version === 0) {
    const nLookups = r.shortVec()
    if (nLookups !== 0) reject('address lookup tables are not allowed')
  }
  if (!r.done()) reject('trailing bytes after the message')
  if (numSigners !== nSigs) reject('signature count does not match the message header')
  if (numSigners > nKeys || numReadonlySigners > numSigners || numReadonlyUnsigned > nKeys - numSigners)
    reject('inconsistent message header')
  if (new Set(accountKeys).size !== accountKeys.length) reject('duplicate account keys')
  return {
    accountKeys,
    instructions,
    messageBytes: wire.slice(messageStart),
    numReadonlySigners,
    numReadonlyUnsigned,
    numSigners,
    recentBlockhash,
    signatures,
    version,
  }
}

function isWritable(tx: ParsedTransaction, index: number): boolean {
  if (index < tx.numSigners) return index < tx.numSigners - tx.numReadonlySigners
  return index < tx.accountKeys.length - tx.numReadonlyUnsigned
}

function readU32LE(d: Uint8Array, offset: number): number {
  return (d[offset] | (d[offset + 1] << 8) | (d[offset + 2] << 16)) + d[offset + 3] * 0x1000000
}

function readU64LE(d: Uint8Array, offset: number): bigint {
  let v = 0n
  for (let i = 7; i >= 0; i--) v = (v << 8n) | BigInt(d[offset + i])
  return v
}

export interface SweepCheck {
  owner: Address
  /** Token accounts closed by this transaction (rent → owner). */
  closed: Address[]
  burned: Address[]
  /** Upper bound of what the sponsor can be charged for this transaction (lamports). */
  maxFeeLamports: bigint
  parsed: ParsedTransaction
}

const isZero = (sig: Uint8Array) => sig.every((b) => b === 0)

/**
 * Structural validation of a sweep transaction the sponsor is asked to pay fees for.
 * Throws RejectError with a short reason; returns facts used for rate limiting otherwise.
 * Does NOT verify the owner's signature (see verifyOwnerSignature) or on-chain state (simulation).
 */
export function checkSponsoredSweep(wire: Uint8Array, sponsor: string): SweepCheck {
  const tx = parseWireTransaction(wire)
  const keys = tx.accountKeys
  // Exactly two signers: [0] sponsor = fee payer, [1] the user. Both writable signers.
  if (tx.numSigners !== 2) reject('exactly two signers (sponsor, owner) are required')
  if (tx.numReadonlySigners !== 0) reject('read-only signers are not allowed')
  if (keys[0] !== sponsor) reject('the sponsor must be the fee payer')
  const owner = keys[1]
  if (owner === sponsor) reject('owner and sponsor must differ')
  if (!isZero(tx.signatures[0])) reject('sponsor signature slot must be empty')
  if (isZero(tx.signatures[1])) reject('the owner signature is missing')

  const ixs = tx.instructions
  if (ixs.length === 0 || ixs.length > MAX_INSTRUCTIONS) reject('unexpected instruction count')

  let cuLimit: number | null = null
  let cuPrice: bigint | null = null
  let nonBudget = 0
  const burned: Address[] = []
  const closed: Address[] = []
  const closedSet = new Set<number>()
  const burnedPending = new Set<number>()
  let sawToken = false

  for (const ix of ixs) {
    if (ix.programIndex === 0 || ix.programIndex >= keys.length) reject('invalid program index')
    const program = keys[ix.programIndex]
    if (isWritable(tx, ix.programIndex)) reject('program account must be read-only')
    for (const a of ix.accounts) {
      if (a >= keys.length) reject('account index out of range')
      // The sponsor must never be an input to any instruction (no transfers, no authority, nothing).
      if (a === 0) reject('the sponsor may only pay fees')
    }

    if (program === COMPUTE_BUDGET_PROGRAM) {
      if (sawToken) reject('compute budget instructions must come first')
      if (ix.accounts.length !== 0) reject('compute budget instruction with accounts')
      const d = ix.data
      if (d[0] === CB_SET_LIMIT && d.length === 5) {
        if (cuLimit !== null) reject('duplicate compute unit limit')
        cuLimit = readU32LE(d, 1)
        if (cuLimit > MAX_CU_LIMIT) reject('compute unit limit too high')
      } else if (d[0] === CB_SET_PRICE && d.length === 9) {
        if (cuPrice !== null) reject('duplicate compute unit price')
        cuPrice = readU64LE(d, 1)
        if (cuPrice > MAX_CU_PRICE_MICROLAMPORTS) reject('priority fee too high')
      } else reject('compute budget instruction not allowed')
      continue
    }

    if (program !== TOKEN_PROGRAM && program !== TOKEN_2022_PROGRAM) reject(`program not allowed: ${program}`)
    sawToken = true
    nonBudget++
    const d = ix.data
    const [account, second, authority] = ix.accounts
    // Exactly 3 accounts: no multisig co-signers, no extra writable accounts riding along.
    if (ix.accounts.length !== 3) reject('token instruction must have exactly 3 accounts')
    if (authority !== 1) reject('the owner must authorise every token instruction')
    if (account <= 1 || second === 0) reject('invalid token account')
    if (account < tx.numSigners) reject('token account cannot be a signer')
    if (
      keys[account] === COMPUTE_BUDGET_PROGRAM ||
      keys[account] === TOKEN_PROGRAM ||
      keys[account] === TOKEN_2022_PROGRAM
    )
      reject('invalid token account')
    if (closedSet.has(account)) reject('account used after close')

    if (d[0] === IX_BURN || d[0] === IX_BURN_CHECKED) {
      const len = d[0] === IX_BURN ? 9 : 10
      if (d.length !== len) reject('malformed burn')
      if (second <= 1) reject('invalid mint')
      if (!isWritable(tx, account) || !isWritable(tx, second)) reject('burn accounts must be writable')
      burnedPending.add(account)
      burned.push(keys[account])
    } else if (d[0] === IX_CLOSE_ACCOUNT) {
      if (d.length !== 1) reject('malformed close')
      // Reclaimed rent goes back to the user – never to anyone else.
      if (second !== 1) reject('rent must go back to the owner')
      if (!isWritable(tx, account)) reject('closed account must be writable')
      closedSet.add(account)
      burnedPending.delete(account)
      closed.push(keys[account])
    } else reject('only burn and close-account instructions are allowed')
  }
  if (closed.length === 0) reject('nothing is closed')
  if (burnedPending.size > 0) reject('every burned account must also be closed')

  const limit = cuLimit !== null ? BigInt(cuLimit) : DEFAULT_CU_PER_IX * BigInt(nonBudget)
  const priority =
    cuPrice !== null
      ? (cuPrice * (limit > BigInt(MAX_CU_LIMIT) ? BigInt(MAX_CU_LIMIT) : limit) + 999_999n) / 1_000_000n
      : 0n
  return {
    burned,
    closed,
    maxFeeLamports: LAMPORTS_PER_SIGNATURE * 2n + priority,
    owner,
    parsed: tx,
  }
}

/** Ed25519 check of the owner's signature over the exact message bytes. */
export async function verifyOwnerSignature(check: SweepCheck): Promise<boolean> {
  try {
    const key = await getPublicKeyFromAddress(check.owner)
    return await verifySignature(key, check.parsed.signatures[1] as SignatureBytes, check.parsed.messageBytes)
  } catch {
    return false
  }
}

/** Puts the sponsor's signature into slot 0 and returns the full wire transaction. */
export function withSponsorSignature(wire: Uint8Array, sponsorSignature: Uint8Array): Uint8Array {
  if (sponsorSignature.length !== 64) reject('bad sponsor signature')
  const out = wire.slice()
  // compact-u16 signature count is 1 byte for ≤ 127 signatures; slot 0 starts at offset 1.
  if (out[0] !== 2) reject('unexpected signature count')
  out.set(sponsorSignature, 1)
  return out
}
