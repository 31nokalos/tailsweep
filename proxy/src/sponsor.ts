/**
 * Devnet fee sponsorship (runtime part). Lets anyone – e.g. hackathon judges with an empty devnet
 * wallet – try a real sweep:
 *   GET  /v1/sponsor                    status: sponsor address, cluster, demo mints, limits
 *   POST /v1/sponsor/demo-junk          { owner, blockhash, lastValidBlockHeight, setupMints? }
 *        → sponsor-signed transactions that create throw-away token accounts for `owner`
 *          (sponsor pays rent + fees; owner signs nothing)
 *   POST /v1/sponsor/sweep              { transaction }  (wallet-signed burn/close tx, sponsor = fee payer)
 *        → the same transaction with the sponsor's fee-payer signature added
 *
 * The app submits the returned transactions through its own devnet RPC. (Public Solana RPCs block
 * Cloudflare Workers, so the Worker deliberately needs no RPC at all; when SPONSOR_RPC_URL is set –
 * local validator, or a keyed devnet RPC – it additionally checks the genesis hash and simulates.)
 *
 * Safety:
 *  - the sponsor key is a Worker secret, a dedicated keypair that only ever holds devnet SOL (it has no
 *    mainnet balance, so anything it signs can't pay fees on mainnet; the app also refuses sponsorship
 *    unless its RPC reports the devnet genesis hash);
 *  - sweep transactions must pass the whitelist in sponsor-validate.ts (only burn/close for accounts the
 *    owner controls, rent back to the owner, sponsor in no instruction, capped priority fee) and carry a
 *    valid owner signature over the exact message the sponsor signs;
 *  - per-wallet, per-IP and global daily caps bound what anyone can make the sponsor spend.
 */
import {
  address,
  type Address,
  appendTransactionMessageInstructions,
  type Blockhash,
  createAddressWithSeed,
  createKeyPairSignerFromBytes,
  createSolanaRpc,
  createTransactionMessage,
  getBase58Decoder,
  getBase58Encoder,
  getBase64Decoder,
  getBase64EncodedWireTransaction,
  getBase64Encoder,
  type Instruction,
  isAddress,
  type KeyPairSigner,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signBytes,
  signTransactionMessageWithSigners,
} from '@solana/kit'
import { getAllocateWithSeedInstruction, getTransferSolInstruction } from '@solana-program/system'
import {
  findAssociatedTokenPda,
  getCreateAssociatedTokenIdempotentInstruction,
  getInitializeMint2Instruction,
  getMintSize,
  getMintToInstruction,
  TOKEN_PROGRAM_ADDRESS,
} from '@solana-program/token'

import type { Bucket } from './limiter'
import { checkSponsoredSweep, RejectError, verifyOwnerSignature, withSponsorSignature } from './sponsor-validate'

export interface SponsorEnv {
  /** 64-byte devnet keypair as a JSON array or base58 string (Worker secret). */
  SPONSOR_SECRET?: string
  /** Optional RPC for extra checks (genesis hash, simulation). Unset in production. */
  SPONSOR_RPC_URL?: string
  /** "localnet" only for `wrangler dev` against a local validator; anything else means devnet. */
  SPONSOR_CLUSTER?: string
  /** Durable Object namespace of SponsorLimiter (atomic daily quotas). */
  SPONSOR_LIMITER?: DurableObjectNamespace
  /** Tests only: run without the limiter binding. */
  SPONSOR_ALLOW_UNLIMITED?: string
}

export const DEVNET_GENESIS = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG'
export const MAINNET_GENESIS = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d'

/** The app stops asking for sponsorship below this balance (keeps a buffer for in-flight requests). */
export const MIN_SPONSOR_BALANCE = 20_000_000n // 0.02 SOL
export const MINT_RENT = 1_461_600n // rent-exempt minimum for an 82-byte mint
export const DEMO_DECIMALS = [0, 6, 9, 6, 9, 0, 6, 9] as const
/** The first DEMO_FUNDED get a worthless balance (→ burn + close), the rest stay empty (→ close only). */
export const DEMO_FUNDED = 5
export const MINTS_PER_SETUP_TX = 2
export const ATA_RENT = 2_039_280n

/** Upper bound of what one demo-junk request can cost the sponsor (rent of 8 token accounts + fee). */
export const DEMO_COST_LAMPORTS = Number(ATA_RENT) * DEMO_DECIMALS.length + 5_000

export const LIMITS = {
  demo: { perOwner: 2, perIp: 3, global: 40 },
  /** Mint setup transactions are signed at most this often per day (they only succeed once). */
  setupPerDay: 4,
  sweep: { perOwner: 15, perIp: 40, global: 600 },
  /** Everything the sponsor may commit per UTC day, in lamports (≈ 0.75 SOL). */
  dailyBudgetLamports: 750_000_000,
} as const

type Json = Record<string, unknown>

const cors = {
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Origin': '*',
}

function json(body: unknown, status = 200) {
  return new Response(
    JSON.stringify(body, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)),
    { headers: { 'Cache-Control': 'no-store', 'Content-Type': 'application/json', ...cors }, status },
  )
}

function fail(status: number, error: string, message: string) {
  return json({ error, message }, status)
}

const jsonErr = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? Number(x) : x)).slice(0, 160)

let signerCache: { secret: string; signer: Promise<KeyPairSigner> } | null = null
function sponsorSigner(env: SponsorEnv): Promise<KeyPairSigner> | null {
  const secret = env.SPONSOR_SECRET?.trim()
  if (!secret) return null
  if (signerCache?.secret === secret) return signerCache.signer
  const bytes = secret.startsWith('[')
    ? Uint8Array.from(JSON.parse(secret) as number[])
    : Uint8Array.from(getBase58Encoder().encode(secret))
  const signer = createKeyPairSignerFromBytes(bytes)
  signerCache = { secret, signer }
  return signer
}

const clusterOf = (env: SponsorEnv): 'devnet' | 'localnet' =>
  env.SPONSOR_CLUSTER === 'localnet' ? 'localnet' : 'devnet'

let genesisOk: string | null = null
/** With an RPC configured: refuse to operate unless it is the expected cluster (never mainnet). */
async function assertRpcCluster(env: SponsorEnv) {
  const url = env.SPONSOR_RPC_URL
  if (!url || genesisOk === url) return
  const genesis = String(await createSolanaRpc(url).getGenesisHash().send())
  if (genesis === MAINNET_GENESIS) throw new Error('sponsor RPC points at mainnet – refusing')
  if (clusterOf(env) === 'devnet' && genesis !== DEVNET_GENESIS) throw new Error('sponsor RPC is not devnet – refusing')
  if (clusterOf(env) === 'localnet' && genesis === DEVNET_GENESIS)
    throw new Error('SPONSOR_CLUSTER=localnet but the RPC is devnet')
  genesisOk = url
}

const today = () => new Date().toISOString().slice(0, 10)

/**
 * Takes all buckets atomically in the SponsorLimiter Durable Object (all or nothing).
 * Without the binding (unit tests) only `allowUnlimited` lets requests through.
 */
async function takeQuota(env: SponsorEnv, buckets: Bucket[]): Promise<string | null> {
  const ns = env.SPONSOR_LIMITER
  if (!ns) return env.SPONSOR_ALLOW_UNLIMITED === 'true' ? null : 'limiter-missing'
  const stub = ns.get(ns.idFromName('global'))
  const res = await stub.fetch('https://limiter/take', {
    body: JSON.stringify({ buckets, day: today() }),
    method: 'POST',
  })
  if (!res.ok) return 'limiter-error'
  const { hit } = (await res.json()) as { hit: string | null }
  return hit
}

/** Client IP for quotas; IPv6 is grouped by /64 (one subscriber usually owns a whole /64). */
export function clientIp(req: Request) {
  const ip = req.headers.get('CF-Connecting-IP') ?? 'unknown'
  if (!ip.includes(':')) return ip
  const [head] = ip.split('::')
  const groups = ip.includes('::') ? head.split(':') : ip.split(':')
  return `${groups.slice(0, 4).join(':')}::/64`
}

/** Reads at most `limit` bytes of the body (also for chunked requests without Content-Length). */
async function readLimited(req: Request, limit: number): Promise<string | null> {
  if (!req.body) return ''
  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const all = new Uint8Array(size)
  let o = 0
  for (const c of chunks) {
    all.set(c, o)
    o += c.byteLength
  }
  return new TextDecoder().decode(all)
}

export async function demoMints(sponsor: Address) {
  return Promise.all(
    DEMO_DECIMALS.map(async (decimals, i) => {
      const seed = `tailsweep-demo-junk-${i}`
      return {
        decimals,
        mint: await createAddressWithSeed({ baseAddress: sponsor, programAddress: TOKEN_PROGRAM_ADDRESS, seed }),
        seed,
      }
    }),
  )
}

export interface Lifetime {
  blockhash: string
  lastValidBlockHeight: bigint
}

async function signed(signer: KeyPairSigner, lifetime: Lifetime, instructions: Instruction[]) {
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(signer, m),
    (m) =>
      setTransactionMessageLifetimeUsingBlockhash(
        { blockhash: lifetime.blockhash as Blockhash, lastValidBlockHeight: lifetime.lastValidBlockHeight },
        m,
      ),
    (m) => appendTransactionMessageInstructions(instructions, m),
  )
  return getBase64EncodedWireTransaction(await signTransactionMessageWithSigners(message))
}

/**
 * Sponsor-only transactions for a demo: optional one-time creation of the shared demo mints
 * (seed accounts of the sponsor – creating an existing one simply fails), then one transaction that
 * creates `owner`'s token accounts for them and mints worthless balances into the first DEMO_FUNDED.
 * The owner is not a signer and gains only token accounts (whose rent comes back to them on sweep).
 */
export async function buildDemoJunkTransactions(
  signer: KeyPairSigner,
  owner: Address,
  lifetime: Lifetime,
  setupMints: boolean,
  random: () => number = Math.random,
) {
  const mints = await demoMints(signer.address)
  const out: string[] = []
  if (setupMints) {
    for (let i = 0; i < mints.length; i += MINTS_PER_SETUP_TX) {
      // transfer + allocateWithSeed (not createAccountWithSeed): still works if someone pre-funded the
      // public mint address with a few lamports to block creation.
      const ixs = mints.slice(i, i + MINTS_PER_SETUP_TX).flatMap((m) => [
        getTransferSolInstruction({ amount: MINT_RENT, destination: m.mint, source: signer }),
        getAllocateWithSeedInstruction({
          base: signer.address,
          baseAccount: signer,
          newAccount: m.mint,
          programAddress: TOKEN_PROGRAM_ADDRESS,
          seed: m.seed,
          space: BigInt(getMintSize()),
        }),
        getInitializeMint2Instruction({
          decimals: m.decimals,
          freezeAuthority: null,
          mint: m.mint,
          mintAuthority: signer.address,
        }),
      ])
      out.push(await signed(signer, lifetime, ixs))
    }
  }
  const ixs: Instruction[] = []
  for (let i = 0; i < mints.length; i++) {
    const { decimals, mint } = mints[i]
    const [ata] = await findAssociatedTokenPda({ mint, owner, tokenProgram: TOKEN_PROGRAM_ADDRESS })
    ixs.push(getCreateAssociatedTokenIdempotentInstruction({ ata, mint, owner, payer: signer }))
    if (i < DEMO_FUNDED) {
      const units = BigInt(1_000 + Math.floor(random() * 999_000))
      ixs.push(
        getMintToInstruction({ amount: units * 10n ** BigInt(decimals), mint, mintAuthority: signer, token: ata }),
      )
    }
  }
  out.push(await signed(signer, lifetime, ixs))
  return out
}

function parseLifetime(body: Json): Lifetime | null {
  const blockhash = typeof body.blockhash === 'string' ? body.blockhash : ''
  if (!isAddress(blockhash)) return null // same encoding as an address: 32 bytes, base58
  const raw = body.lastValidBlockHeight
  if (!(typeof raw === 'string' || typeof raw === 'number') || !/^\d{1,15}$/.test(String(raw))) return null
  return { blockhash, lastValidBlockHeight: BigInt(raw) }
}

export async function handleSponsor(req: Request, env: SponsorEnv, action: string | undefined): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
  const signerP = sponsorSigner(env)
  if (!signerP) return fail(503, 'sponsor-disabled', 'Fee sponsorship is not configured on this server.')
  const signer = await signerP
  const cluster = clusterOf(env)
  try {
    await assertRpcCluster(env)
  } catch (e) {
    return fail(503, 'sponsor-misconfigured', String(e instanceof Error ? e.message : e).slice(0, 200))
  }

  if (!action) {
    if (req.method !== 'GET') return fail(405, 'method', 'GET only')
    return json({
      cluster,
      demoMints: (await demoMints(signer.address)).map((m) => ({ decimals: m.decimals, mint: m.mint })),
      enabled: true,
      limits: LIMITS,
      minBalanceLamports: MIN_SPONSOR_BALANCE,
      sponsor: signer.address,
    })
  }
  if (req.method !== 'POST') return fail(405, 'method', 'POST only')
  // Bodies are tiny (≤ ~1.7 KB transaction); refuse anything large before parsing.
  const length = Number(req.headers.get('Content-Length') ?? '0')
  if (!Number.isFinite(length) || length > 4096) return fail(413, 'too-large', 'Request body too large')
  let body: Json
  try {
    const text = await readLimited(req, 4096)
    if (text === null) return fail(413, 'too-large', 'Request body too large')
    body = JSON.parse(text) as Json
  } catch {
    return fail(400, 'bad-request', 'JSON body expected')
  }
  if (!body || typeof body !== 'object') return fail(400, 'bad-request', 'JSON object expected')
  const ip = clientIp(req)

  if (action === 'demo-junk') {
    const owner = typeof body.owner === 'string' ? body.owner.trim() : ''
    if (!isAddress(owner)) return fail(400, 'bad-request', 'owner: a base58 wallet address')
    if (owner === signer.address) return fail(400, 'bad-request', 'owner cannot be the sponsor')
    const lifetime = parseLifetime(body)
    if (!lifetime) return fail(400, 'bad-request', 'blockhash and lastValidBlockHeight of a recent devnet block')
    const buckets: Bucket[] = [
      { key: `demo:o:${owner}`, limit: LIMITS.demo.perOwner },
      { key: `demo:ip:${ip}`, limit: LIMITS.demo.perIp },
      { key: 'demo:all', limit: LIMITS.demo.global },
      { cost: DEMO_COST_LAMPORTS, key: 'budget', limit: LIMITS.dailyBudgetLamports },
    ]
    const limited = await takeQuota(env, buckets)
    if (limited) return fail(429, 'rate-limit', 'Daily limit for sponsored demo tokens reached. Try again tomorrow.')
    // Mint setup has its own small daily gate; when it's used up, the junk transaction is still returned.
    const setup =
      body.setupMints === true && (await takeQuota(env, [{ key: 'setup:all', limit: LIMITS.setupPerDay }])) === null
    const transactions = await buildDemoJunkTransactions(signer, address(owner), lifetime, setup)
    return json({ cluster, setup, sponsor: signer.address, transactions })
  }

  if (action === 'sweep') {
    const b64 = typeof body.transaction === 'string' ? body.transaction : ''
    if (!b64 || b64.length > 1700) return fail(400, 'bad-request', 'transaction: base64 wire transaction')
    let wire: Uint8Array
    try {
      wire = Uint8Array.from(getBase64Encoder().encode(b64))
    } catch {
      return fail(400, 'bad-request', 'transaction is not valid base64')
    }
    let check
    try {
      check = checkSponsoredSweep(wire, signer.address)
    } catch (e) {
      if (e instanceof RejectError) return fail(422, 'rejected', `Not sponsored: ${e.message}`)
      return fail(400, 'bad-request', 'Could not parse the transaction')
    }
    if (!(await verifyOwnerSignature(check))) return fail(422, 'rejected', 'Not sponsored: invalid owner signature')
    const limited = await takeQuota(env, [
      { key: `sweep:o:${check.owner}`, limit: LIMITS.sweep.perOwner },
      { key: `sweep:ip:${ip}`, limit: LIMITS.sweep.perIp },
      { key: 'sweep:all', limit: LIMITS.sweep.global },
      { cost: Number(check.maxFeeLamports), key: 'budget', limit: LIMITS.dailyBudgetLamports },
    ])
    if (limited) return fail(429, 'rate-limit', 'Daily limit for sponsored sweeps reached. Try again tomorrow.')

    const sponsorSig = await signBytes(signer.keyPair.privateKey, check.parsed.messageBytes)
    const full = withSponsorSignature(wire, sponsorSig)
    const fullB64 = getBase64Decoder().decode(full)
    if (env.SPONSOR_RPC_URL) {
      // Extra layer when an RPC is available: full simulation with signature verification.
      const sim = await createSolanaRpc(env.SPONSOR_RPC_URL)
        .simulateTransaction(fullB64 as never, {
          commitment: 'confirmed',
          encoding: 'base64',
          replaceRecentBlockhash: false,
          sigVerify: true,
        })
        .send()
      if (sim.value.err)
        return fail(422, 'simulation-failed', `Not sponsored: simulation failed (${jsonErr(sim.value.err)})`)
    }
    return json({
      closed: check.closed.length,
      cluster,
      // The fee payer's signature is the transaction id.
      signature: getBase58Decoder().decode(sponsorSig),
      sponsor: signer.address,
      transaction: fullB64,
    })
  }
  return fail(404, 'not-found', 'unknown sponsor action')
}
