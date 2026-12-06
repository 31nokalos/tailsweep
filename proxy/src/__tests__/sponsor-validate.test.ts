import {
  address,
  appendTransactionMessageInstructions,
  type Blockhash,
  compileTransaction,
  createNoopSigner,
  createTransactionMessage,
  generateKeyPairSigner,
  getTransactionEncoder,
  type Instruction,
  type KeyPairSigner,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signBytes,
  type Transaction,
} from '@solana/kit'
import { getTransferSolInstruction } from '@solana-program/system'
import {
  getApproveInstruction,
  getBurnInstruction,
  getCloseAccountInstruction,
  getSetAuthorityInstruction,
  getTransferInstruction,
  AuthorityType,
} from '@solana-program/token'

import { buildSweepTransactions, type SweepTarget } from '../../../src/lib/sweep'
import {
  checkSponsoredSweep,
  MAX_CU_PRICE_MICROLAMPORTS,
  parseWireTransaction,
  RejectError,
  TOKEN_2022_PROGRAM,
  TOKEN_PROGRAM,
  verifyOwnerSignature,
  withSponsorSignature,
} from '../sponsor-validate'

const BLOCKHASH = { blockhash: 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG', lastValidBlockHeight: 100n }
const JUNK_MINT = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU'
const ACC = (i: number) =>
  [
    '4Nd1mBQtrMJVYVfKf2PJy9NZUZdTAsp7D4xWLs4gDB4T',
    'Gh9ZwEmdLJ8DscKNTkTqPbNwLNNBjuSzaG9Vp2KKtKJr',
    '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin',
    'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
    'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
    'mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So',
  ][i]

const target = (i: number, amount = 10n, program = TOKEN_PROGRAM): SweepTarget => ({
  amountRaw: amount,
  isNative: false,
  lamports: 2_039_280n,
  mint: JUNK_MINT,
  programAddress: program,
  pubkey: ACC(i),
})

let owner: KeyPairSigner
let sponsor: KeyPairSigner
let other: KeyPairSigner

beforeAll(async () => {
  owner = await generateKeyPairSigner()
  sponsor = await generateKeyPairSigner()
  other = await generateKeyPairSigner()
})

const encode = (tx: Transaction) => Uint8Array.from(getTransactionEncoder().encode(tx))

/** Owner signs slot 1 (as the wallet would via MWA). */
async function ownerSign(wire: Uint8Array, signer = owner, slot = 1) {
  const parsed = parseWireTransaction(wire)
  const sig = await signBytes(signer.keyPair.privateKey, parsed.messageBytes)
  const out = wire.slice()
  out.set(sig, 1 + 64 * slot)
  return out
}

function compile(instructions: Instruction[], feePayer: string, version: 0 | 'legacy' = 0) {
  const message = pipe(
    createTransactionMessage({ version }),
    (m) => setTransactionMessageFeePayerSigner(createNoopSigner(address(feePayer)), m),
    (m) =>
      setTransactionMessageLifetimeUsingBlockhash(
        { blockhash: BLOCKHASH.blockhash as Blockhash, lastValidBlockHeight: 100n },
        m,
      ),
    (m) => appendTransactionMessageInstructions(instructions, m),
  )
  return encode(compileTransaction(message))
}

function expectReject(fn: () => unknown, pattern?: RegExp) {
  try {
    fn()
  } catch (e) {
    expect(e).toBeInstanceOf(RejectError)
    if (pattern) expect((e as Error).message).toMatch(pattern)
    return
  }
  throw new Error('expected the transaction to be rejected')
}

async function validSweep(targets = [target(0), target(1, 0n), target(2, 5n, TOKEN_2022_PROGRAM)]) {
  const [tx] = buildSweepTransactions([targets], owner.address, BLOCKHASH, undefined, sponsor.address)
  return ownerSign(encode(tx))
}

describe('sponsored sweep validation', () => {
  it('accepts the app-built burn+close transaction signed by the owner', async () => {
    const wire = await validSweep()
    const check = checkSponsoredSweep(wire, sponsor.address)
    expect(check.owner).toBe(owner.address)
    expect(check.closed).toEqual([ACC(0), ACC(1), ACC(2)])
    expect(check.burned).toEqual([ACC(0), ACC(2)])
    expect(check.maxFeeLamports).toBe(10_000n)
    expect(await verifyOwnerSignature(check)).toBe(true)
  })

  it('accepts a full batch of 8 accounts', async () => {
    const wire = await validSweep(Array.from({ length: 8 }, (_, i) => target(i)))
    expect(checkSponsoredSweep(wire, sponsor.address).closed).toHaveLength(8)
  })

  it('puts the sponsor signature in slot 0 without touching the rest', async () => {
    const wire = await validSweep()
    const sig = new Uint8Array(64).fill(7)
    const signed = withSponsorSignature(wire, sig)
    expect(signed.slice(1, 65)).toEqual(sig)
    expect(signed.slice(65)).toEqual(wire.slice(65))
  })

  it('rejects when the sponsor is not the fee payer', async () => {
    const [tx] = buildSweepTransactions([[target(0)]], owner.address, BLOCKHASH)
    const wire = await ownerSign(encode(tx), owner, 0)
    expectReject(() => checkSponsoredSweep(wire, sponsor.address), /signers|fee payer/)
  })

  it('rejects a transaction the owner has not signed', async () => {
    const [tx] = buildSweepTransactions([[target(0)]], owner.address, BLOCKHASH, undefined, sponsor.address)
    expectReject(() => checkSponsoredSweep(encode(tx), sponsor.address), /signature is missing/)
  })

  it('rejects a pre-filled sponsor signature slot', async () => {
    const wire = await validSweep()
    wire.set(new Uint8Array(64).fill(1), 1)
    expectReject(() => checkSponsoredSweep(wire, sponsor.address), /sponsor signature/)
  })

  it('detects a message altered after the owner signed', async () => {
    const wire = await validSweep()
    const tampered = wire.slice()
    tampered[tampered.length - 1] ^= 0xff // last instruction data byte (close → something else) or amount
    let check
    try {
      check = checkSponsoredSweep(tampered, sponsor.address)
    } catch (e) {
      expect(e).toBeInstanceOf(RejectError)
      return
    }
    expect(await verifyOwnerSignature(check)).toBe(false)
  })

  it('rejects a signature from someone other than the owner', async () => {
    const [tx] = buildSweepTransactions([[target(0)]], owner.address, BLOCKHASH, undefined, sponsor.address)
    const wire = await ownerSign(encode(tx), other)
    const check = checkSponsoredSweep(wire, sponsor.address)
    expect(await verifyOwnerSignature(check)).toBe(false)
  })

  it('rejects a SOL transfer out of the sponsor', async () => {
    const o = createNoopSigner(owner.address)
    const ixs = [
      getCloseAccountInstruction({ account: address(ACC(0)), destination: owner.address, owner: o }),
      getTransferSolInstruction({
        amount: 1_000_000_000n,
        destination: owner.address,
        source: createNoopSigner(sponsor.address),
      }),
    ]
    const wire = await ownerSign(compile(ixs, sponsor.address))
    expectReject(() => checkSponsoredSweep(wire, sponsor.address), /sponsor may only pay fees|program not allowed/)
  })

  it('rejects a SOL transfer from the owner (other programs are not allowed)', async () => {
    const o = createNoopSigner(owner.address)
    const ixs = [
      getCloseAccountInstruction({ account: address(ACC(0)), destination: owner.address, owner: o }),
      getTransferSolInstruction({ amount: 1n, destination: address(ACC(3)), source: o }),
    ]
    const wire = await ownerSign(compile(ixs, sponsor.address))
    expectReject(() => checkSponsoredSweep(wire, sponsor.address), /program not allowed/)
  })

  it('rejects rent going anywhere but the owner', async () => {
    const o = createNoopSigner(owner.address)
    const wire = await ownerSign(
      compile(
        [getCloseAccountInstruction({ account: address(ACC(0)), destination: address(ACC(5)), owner: o })],
        sponsor.address,
      ),
    )
    expectReject(() => checkSponsoredSweep(wire, sponsor.address), /rent must go back|read-only signers/)
    // owner writable through a legit close, second close pays someone else
    const mixed = await ownerSign(
      compile(
        [
          getCloseAccountInstruction({ account: address(ACC(0)), destination: owner.address, owner: o }),
          getCloseAccountInstruction({ account: address(ACC(1)), destination: address(ACC(5)), owner: o }),
        ],
        sponsor.address,
      ),
    )
    expectReject(() => checkSponsoredSweep(mixed, sponsor.address), /rent must go back/)
  })

  it('rejects rent sent to the sponsor', async () => {
    const o = createNoopSigner(owner.address)
    const wire = await ownerSign(
      compile(
        [
          getCloseAccountInstruction({ account: address(ACC(1)), destination: owner.address, owner: o }),
          getCloseAccountInstruction({ account: address(ACC(0)), destination: sponsor.address, owner: o }),
        ],
        sponsor.address,
      ),
    )
    expectReject(() => checkSponsoredSweep(wire, sponsor.address), /sponsor may only pay fees/)
  })

  it('rejects token transfers, approvals and authority changes', async () => {
    const o = createNoopSigner(owner.address)
    const close = getCloseAccountInstruction({ account: address(ACC(0)), destination: owner.address, owner: o })
    for (const ix of [
      getTransferInstruction({ amount: 5n, authority: o, destination: address(ACC(1)), source: address(ACC(0)) }),
      getApproveInstruction({ amount: 5n, delegate: address(ACC(4)), owner: o, source: address(ACC(0)) }),
      getSetAuthorityInstruction({
        authorityType: AuthorityType.CloseAccount,
        newAuthority: address(ACC(4)),
        owned: address(ACC(0)),
        owner: o,
      }),
    ]) {
      const wire = await ownerSign(compile([ix, close], sponsor.address))
      expectReject(() => checkSponsoredSweep(wire, sponsor.address))
    }
  })

  it('rejects a burn whose account is not closed', async () => {
    const o = createNoopSigner(owner.address)
    const wire = await ownerSign(
      compile(
        [
          getBurnInstruction({ account: address(ACC(0)), amount: 1n, authority: o, mint: address(ACC(3)) }),
          getCloseAccountInstruction({ account: address(ACC(1)), destination: owner.address, owner: o }),
        ],
        sponsor.address,
      ),
    )
    expectReject(() => checkSponsoredSweep(wire, sponsor.address), /burned account must also be closed/)
  })

  it('rejects instructions authorised by someone other than the owner (third signer)', async () => {
    const third = createNoopSigner(other.address)
    const wire = compile(
      [getCloseAccountInstruction({ account: address(ACC(0)), destination: owner.address, owner: third })],
      sponsor.address,
    )
    expectReject(() => checkSponsoredSweep(wire, sponsor.address))
  })

  it('rejects a transaction that only burns (nothing closed)', async () => {
    const o = createNoopSigner(owner.address)
    const wire = await ownerSign(
      compile(
        [getBurnInstruction({ account: address(ACC(0)), amount: 1n, authority: o, mint: address(ACC(3)) })],
        sponsor.address,
      ),
    )
    expectReject(() => checkSponsoredSweep(wire, sponsor.address))
  })

  it('rejects the sponsor used as the token authority', async () => {
    const s = createNoopSigner(sponsor.address)
    const wire = compile(
      [getCloseAccountInstruction({ account: address(ACC(0)), destination: sponsor.address, owner: s })],
      sponsor.address,
    )
    expectReject(() => checkSponsoredSweep(wire, sponsor.address))
  })

  it('caps the priority fee', async () => {
    const o = createNoopSigner(owner.address)
    const close = getCloseAccountInstruction({ account: address(ACC(0)), destination: owner.address, owner: o })
    const price = (p: bigint) => {
      const data = new Uint8Array(9)
      data[0] = 3
      new DataView(data.buffer).setBigUint64(1, p, true)
      return { data, programAddress: address('ComputeBudget111111111111111111111111111111') } as Instruction
    }
    const ok = await ownerSign(compile([price(MAX_CU_PRICE_MICROLAMPORTS), close], sponsor.address))
    expect(checkSponsoredSweep(ok, sponsor.address).maxFeeLamports).toBe(10_000n + 2_000n)
    const tooHigh = await ownerSign(compile([price(MAX_CU_PRICE_MICROLAMPORTS + 1n), close], sponsor.address))
    expectReject(() => checkSponsoredSweep(tooHigh, sponsor.address), /priority fee/)
  })

  it('rejects compute budget instructions after token instructions and unknown budget variants', async () => {
    const o = createNoopSigner(owner.address)
    const close = getCloseAccountInstruction({ account: address(ACC(0)), destination: owner.address, owner: o })
    const heap = {
      data: new Uint8Array([1, 0, 0, 1, 0]),
      programAddress: address('ComputeBudget111111111111111111111111111111'),
    } as Instruction
    expectReject(() => checkSponsoredSweep(compile([heap, close], sponsor.address), sponsor.address))
  })

  it('rejects trailing bytes, truncation and oversize input', async () => {
    const wire = await validSweep()
    const longer = new Uint8Array(wire.length + 1)
    longer.set(wire)
    expectReject(() => checkSponsoredSweep(longer, sponsor.address), /trailing/)
    expectReject(() => checkSponsoredSweep(wire.slice(0, wire.length - 3), sponsor.address))
    expectReject(() => checkSponsoredSweep(new Uint8Array(1300), sponsor.address))
    expectReject(() => checkSponsoredSweep(new Uint8Array(0), sponsor.address))
  })

  it('rejects v0 address lookup tables and unknown versions', async () => {
    const wire = await validSweep()
    const withLookup = new Uint8Array(wire.length + 34)
    withLookup.set(wire)
    withLookup[wire.length - 1] = 1 // lookup count 1
    expectReject(() => checkSponsoredSweep(withLookup, sponsor.address))
    const v1 = wire.slice()
    v1[1 + 64 * 2] = 0x81
    expectReject(() => checkSponsoredSweep(v1, sponsor.address), /version/)
  })

  it('accepts a legacy message too', async () => {
    const o = createNoopSigner(owner.address)
    const wire = await ownerSign(
      compile(
        [getCloseAccountInstruction({ account: address(ACC(0)), destination: owner.address, owner: o })],
        sponsor.address,
        'legacy',
      ),
    )
    expect(checkSponsoredSweep(wire, sponsor.address).closed).toEqual([ACC(0)])
  })
})
