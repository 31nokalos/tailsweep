import { generateKeyPairSigner, getBase64Encoder } from '@solana/kit'

import {
  buildDemoJunkTransactions,
  clientIp,
  DEMO_DECIMALS,
  demoMints,
  handleSponsor,
  MINT_RENT,
  MINTS_PER_SETUP_TX,
} from '../sponsor'
import { parseWireTransaction } from '../sponsor-validate'

const LIFETIME = { blockhash: 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG', lastValidBlockHeight: 100n }
const SYSTEM = '11111111111111111111111111111111'
const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
const ATA = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'

const env = async () => {
  const bytes = new Uint8Array(64)
  const kp = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', (kp as CryptoKeyPair).privateKey))
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', (kp as CryptoKeyPair).publicKey))
  bytes.set(pkcs8.slice(-32), 0)
  bytes.set(raw, 32)
  return { SPONSOR_ALLOW_UNLIMITED: 'true', SPONSOR_SECRET: JSON.stringify(Array.from(bytes)) }
}

describe('sponsored demo junk', () => {
  it('only the sponsor signs; the owner only receives token accounts', async () => {
    const sponsor = await generateKeyPairSigner()
    const owner = await generateKeyPairSigner()
    const txs = await buildDemoJunkTransactions(sponsor, owner.address, LIFETIME, true, () => 0.5)
    expect(txs).toHaveLength(Math.ceil(DEMO_DECIMALS.length / MINTS_PER_SETUP_TX) + 1)
    const mints = new Set((await demoMints(sponsor.address)).map((m) => m.mint))
    for (const b64 of txs) {
      const wire = Uint8Array.from(getBase64Encoder().encode(b64))
      expect(wire.length).toBeLessThanOrEqual(1232)
      const tx = parseWireTransaction(wire)
      expect(tx.numSigners).toBe(1)
      expect(tx.accountKeys.indexOf(owner.address)).not.toBe(0)
      expect(tx.accountKeys[0]).toBe(sponsor.address)
      for (const ix of tx.instructions) {
        const program = tx.accountKeys[ix.programIndex]
        expect([SYSTEM, TOKEN, ATA]).toContain(program)
        // System: only Transfer (2) of exactly the mint rent into a demo mint, and AllocateWithSeed (9)
        if (program === SYSTEM) {
          expect([2, 9]).toContain(ix.data[0])
          if (ix.data[0] === 2) {
            expect(mints.has(tx.accountKeys[ix.accounts[1]])).toBe(true)
            expect(new DataView(ix.data.buffer, ix.data.byteOffset).getBigUint64(4, true)).toBe(MINT_RENT)
          }
        }
      }
    }
    // The last transaction creates the owner's accounts for the shared mints only.
    const junk = parseWireTransaction(Uint8Array.from(getBase64Encoder().encode(txs[txs.length - 1])))
    const programs = junk.instructions.map((ix) => junk.accountKeys[ix.programIndex])
    expect(programs.filter((p) => p === ATA)).toHaveLength(DEMO_DECIMALS.length)
    expect(junk.accountKeys).toContain(owner.address)
    for (const m of mints) expect(junk.accountKeys).toContain(m)
  })

  it('without setup it is a single transaction', async () => {
    const sponsor = await generateKeyPairSigner()
    const owner = await generateKeyPairSigner()
    expect(await buildDemoJunkTransactions(sponsor, owner.address, LIFETIME, false)).toHaveLength(1)
  })
})

describe('sponsor endpoints (no RPC, no KV)', () => {
  const post = (action: string, body: unknown) =>
    new Request(`https://x/v1/sponsor/${action}`, { body: JSON.stringify(body), method: 'POST' })

  it('reports devnet and rejects junk input', async () => {
    const e = await env()
    const status = await (await handleSponsor(new Request('https://x/v1/sponsor'), e, undefined)).json()
    expect(status.cluster).toBe('devnet')
    expect(status.demoMints).toHaveLength(DEMO_DECIMALS.length)
    expect((await handleSponsor(post('demo-junk', { owner: 'nope' }), e, 'demo-junk')).status).toBe(400)
    expect(
      (
        await handleSponsor(
          post('demo-junk', { blockhash: 'x', lastValidBlockHeight: 1, owner: status.sponsor }),
          e,
          'demo-junk',
        )
      ).status,
    ).toBe(400)
    const bad = await handleSponsor(post('sweep', { transaction: 'AQ==' }), e, 'sweep')
    expect([400, 422]).toContain(bad.status)
    expect((await handleSponsor(post('withdraw', {}), e, 'withdraw')).status).toBe(404)
  })

  it('is disabled without a secret', async () => {
    expect((await handleSponsor(new Request('https://x/v1/sponsor'), {}, undefined)).status).toBe(503)
  })
})

describe('sponsor quotas', () => {
  it('fails closed without the limiter binding', async () => {
    const res = await handleSponsor(
      new Request('https://x/v1/sponsor/demo-junk', {
        body: JSON.stringify({
          blockhash: 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG',
          lastValidBlockHeight: 5,
          owner: 'FYJhrFW4mBnMk8BcrpsR8sgXhDcFV2wtWoyENcZBjVq8',
        }),
        method: 'POST',
      }),
      { SPONSOR_SECRET: (await env()).SPONSOR_SECRET },
      'demo-junk',
    )
    expect(res.status).toBe(429)
  })

  it('refuses large bodies', async () => {
    const big = new Request('https://x/v1/sponsor/sweep', {
      body: JSON.stringify({ transaction: 'A'.repeat(5000) }),
      headers: { 'Content-Length': '5020' },
      method: 'POST',
    })
    expect((await handleSponsor(big, await env(), 'sweep')).status).toBe(413)
  })
})

describe('clientIp', () => {
  const req = (ip: string) => new Request('https://x', { headers: { 'CF-Connecting-IP': ip } })
  it('groups IPv6 by /64 and keeps IPv4', () => {
    expect(clientIp(req('2001:db8:1:2:aaaa::1'))).toBe('2001:db8:1:2::/64')
    expect(clientIp(req('2001:db8:1:2:bbbb:cccc:dddd:eeee'))).toBe('2001:db8:1:2::/64')
    expect(clientIp(req('203.0.113.9'))).toBe('203.0.113.9')
  })
})
