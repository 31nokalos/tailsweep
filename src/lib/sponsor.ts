/**
 * Client for the devnet fee sponsor on the TailSweep proxy (see proxy/src/sponsor.ts).
 * Test networks only: the app never asks for sponsorship on mainnet, and the server refuses
 * to run on anything but devnet.
 */
import type { ClusterKind } from './explorer'

export interface SponsorStatus {
  enabled: boolean
  cluster: 'devnet' | 'localnet'
  sponsor: string
  /** Shared demo-junk mints (sponsor seed accounts) – created once, on first use. */
  demoMints: string[]
  /** Below this balance the app treats the sponsor as out of funds. */
  minBalanceLamports: bigint
}

export class SponsorError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message)
    this.name = 'SponsorError'
  }
}

/** Networks where sponsorship may be used at all. */
export function sponsorAllowedOn(kind: ClusterKind): boolean {
  return kind === 'devnet' || kind === 'localnet'
}

export function parseSponsorStatus(body: unknown): SponsorStatus | null {
  const b = (body ?? {}) as Record<string, unknown>
  if (b.enabled !== true || typeof b.sponsor !== 'string') return null
  if (b.cluster !== 'devnet' && b.cluster !== 'localnet') return null
  let min = 20_000_000n
  try {
    min = BigInt(String(b.minBalanceLamports ?? min))
  } catch {
    /* keep default */
  }
  const demoMints = Array.isArray(b.demoMints)
    ? (b.demoMints as { mint?: unknown }[]).map((m) => m?.mint).filter((m): m is string => typeof m === 'string')
    : []
  return { cluster: b.cluster, demoMints, enabled: true, minBalanceLamports: min, sponsor: b.sponsor }
}

/** The sponsor exists for this wallet's network (mainnet: never). */
export function sponsorMatches(status: SponsorStatus | null | undefined, kind: ClusterKind): boolean {
  return !!status && sponsorAllowedOn(kind) && status.cluster === kind
}

/** Usable right now: right network and enough test SOL (balance read through the app's own RPC). */
export function sponsorUsable(
  status: SponsorStatus | null | undefined,
  kind: ClusterKind,
  balanceLamports: bigint | null | undefined,
): boolean {
  return (
    sponsorMatches(status, kind) &&
    balanceLamports !== null &&
    balanceLamports !== undefined &&
    balanceLamports >= status!.minBalanceLamports
  )
}

async function request(base: string, path: string, init?: RequestInit) {
  let res: Response
  try {
    res = await fetch(`${base}${path}`, {
      ...init,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    })
  } catch {
    throw new SponsorError('Could not reach the TailSweep sponsor service. Check your connection.', 'network', 0)
  }
  let body: Record<string, unknown> = {}
  try {
    body = (await res.json()) as Record<string, unknown>
  } catch {
    /* non-JSON error page */
  }
  if (!res.ok) {
    const code = typeof body.error === 'string' ? body.error : 'error'
    const message =
      code === 'sponsor-empty'
        ? 'The devnet fee sponsor is out of test SOL right now. Get free devnet SOL at faucet.solana.com and try again.'
        : typeof body.message === 'string'
          ? body.message
          : `Sponsor service error (${res.status}).`
    throw new SponsorError(message, code, res.status)
  }
  return body
}

export async function fetchSponsorStatus(base: string): Promise<SponsorStatus | null> {
  try {
    return parseSponsorStatus(await request(base, '/v1/sponsor'))
  } catch (e) {
    if (e instanceof SponsorError && (e.code === 'sponsor-disabled' || e.status === 404)) return null
    throw e
  }
}

/**
 * Sponsor-signed transactions that create demo junk for `owner` (setup of the shared mints first when
 * `setupMints`). The app submits them through its own RPC.
 */
export async function requestDemoJunk(
  base: string,
  owner: string,
  lifetime: { blockhash: string; lastValidBlockHeight: bigint },
  setupMints: boolean,
): Promise<string[]> {
  const body = await request(base, '/v1/sponsor/demo-junk', {
    body: JSON.stringify({
      blockhash: lifetime.blockhash,
      lastValidBlockHeight: lifetime.lastValidBlockHeight.toString(),
      owner,
      setupMints,
    }),
    method: 'POST',
  })
  const txs = body.transactions
  if (!Array.isArray(txs) || txs.length === 0 || !txs.every((t) => typeof t === 'string'))
    throw new SponsorError('Unexpected sponsor response.', 'bad-response', 200)
  return txs as string[]
}

/**
 * Sends one wallet-signed sweep transaction to the sponsor, which validates it and adds its fee-payer
 * signature. Returns the fully signed transaction (base64) for the app to submit.
 */
export async function cosignSponsoredSweep(base: string, transactionBase64: string): Promise<string> {
  const body = await request(base, '/v1/sponsor/sweep', {
    body: JSON.stringify({ transaction: transactionBase64 }),
    method: 'POST',
  })
  if (typeof body.transaction !== 'string') throw new SponsorError('Unexpected sponsor response.', 'bad-response', 200)
  return body.transaction
}
