import {
  address,
  generateKeyPairSigner,
  getBase64EncodedWireTransaction,
  getCompiledTransactionMessageDecoder,
  signBytes,
  type Transaction,
} from '@solana/kit'

import { verifyCosigned } from '@/features/sweep/execute-sweep'

import { parseSponsorStatus, sponsorAllowedOn, sponsorUsable } from '../sponsor'
import { buildSweepTransactions } from '../sweep'

const OWNER = 'FYJhrFW4mBnMk8BcrpsR8sgXhDcFV2wtWoyENcZBjVq8'
const SPONSOR = 'HcJPCgPSGjbhhM7LYN98wba52zTRjEWjjvCUxYqeuDb9'
const BH = { blockhash: 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG', lastValidBlockHeight: 10n }
const target = {
  amountRaw: 5n,
  isNative: false,
  lamports: 2_039_280n,
  mint: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU',
  programAddress: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
  pubkey: '4Nd1mBQtrMJVYVfKf2PJy9NZUZdTAsp7D4xWLs4gDB4T',
}

describe('sponsor status', () => {
  const ok = {
    cluster: 'devnet',
    demoMints: [{ decimals: 0, mint: 'So11111111111111111111111111111111111111112' }],
    enabled: true,
    minBalanceLamports: '20000000',
    sponsor: SPONSOR,
  }

  it('parses the proxy status', () => {
    expect(parseSponsorStatus(ok)).toEqual({
      cluster: 'devnet',
      demoMints: ['So11111111111111111111111111111111111111112'],
      enabled: true,
      minBalanceLamports: 20_000_000n,
      sponsor: SPONSOR,
    })
    expect(parseSponsorStatus({ ...ok, cluster: 'mainnet' })).toBeNull()
    expect(parseSponsorStatus({ error: 'sponsor-disabled' })).toBeNull()
  })

  it('is never usable on mainnet, only on the matching test network, only when funded', () => {
    const s = parseSponsorStatus(ok)
    expect(sponsorAllowedOn('mainnet')).toBe(false)
    expect(sponsorUsable(s, 'mainnet', 10n ** 12n)).toBe(false)
    expect(sponsorUsable(s, 'devnet', 5_000_000_000n)).toBe(true)
    expect(sponsorUsable(s, 'localnet', 5_000_000_000n)).toBe(false)
    expect(sponsorUsable(s, 'devnet', 19_999_999n)).toBe(false)
    expect(sponsorUsable(s, 'devnet', null)).toBe(false)
    expect(sponsorUsable(null, 'devnet', 5_000_000_000n)).toBe(false)
  })
})

describe('sponsored sweep transaction', () => {
  it('makes the sponsor fee payer only; the owner still signs and receives the rent', () => {
    const [tx] = buildSweepTransactions([[target]], OWNER, BH, undefined, SPONSOR)
    const msg = getCompiledTransactionMessageDecoder().decode(tx.messageBytes) as unknown as {
      staticAccounts: string[]
      instructions: { accountIndices?: number[] }[]
    }
    expect(Object.keys(tx.signatures)).toEqual([SPONSOR, OWNER])
    expect(msg.staticAccounts[0]).toBe(address(SPONSOR))
    for (const ix of msg.instructions) expect(ix.accountIndices ?? []).not.toContain(0)
    const close = msg.instructions[msg.instructions.length - 1]
    expect(msg.staticAccounts[close.accountIndices![1]]).toBe(OWNER)
  })

  it('falls back to the owner as fee payer without a sponsor (or when sponsor = owner)', () => {
    for (const fp of [undefined, OWNER]) {
      const [tx] = buildSweepTransactions([[target]], OWNER, BH, undefined, fp)
      expect(Object.keys(tx.signatures)).toEqual([OWNER])
    }
  })
})

describe('verifyCosigned (app side)', () => {
  it('accepts only the same message with the same owner signature plus a sponsor signature', async () => {
    const owner = await generateKeyPairSigner()
    const sponsor = await generateKeyPairSigner()
    const [tx] = buildSweepTransactions([[target]], owner.address, BH, undefined, sponsor.address)
    const ownerSig = await signBytes(owner.keyPair.privateKey, tx.messageBytes)
    const signed = { ...tx, signatures: { ...tx.signatures, [owner.address]: ownerSig } } as Transaction
    const sponsorSig = await signBytes(sponsor.keyPair.privateKey, tx.messageBytes)
    const cosigned = {
      ...signed,
      signatures: { [sponsor.address]: sponsorSig, [owner.address]: ownerSig },
    } as Transaction
    expect(() =>
      verifyCosigned(signed, getBase64EncodedWireTransaction(cosigned), sponsor.address, owner.address),
    ).not.toThrow()
    // sponsor did not sign
    expect(() =>
      verifyCosigned(signed, getBase64EncodedWireTransaction(signed), sponsor.address, owner.address),
    ).toThrow(/did not sign/)
    // different message (another blockhash)
    const [other] = buildSweepTransactions(
      [[target]],
      owner.address,
      { ...BH, blockhash: '4Nd1mBQtrMJVYVfKf2PJy9NZUZdTAsp7D4xWLs4gDB4T' },
      undefined,
      sponsor.address,
    )
    const otherCosigned = {
      ...other,
      signatures: { [sponsor.address]: sponsorSig, [owner.address]: ownerSig },
    } as Transaction
    expect(() =>
      verifyCosigned(signed, getBase64EncodedWireTransaction(otherCosigned), sponsor.address, owner.address),
    ).toThrow(/different transaction/)
  })
})
