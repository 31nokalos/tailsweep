/**
 * Client for the TailSweep proxy (CoinGecko on-chain data). Small concurrency limiter so a
 * wallet with hundreds of tokens doesn't burst the rate limit, plus 429 retry with backoff.
 */
import { getApiBase } from './settings'

export type ApiErrorKind = 'rate-limit' | 'not-found' | 'network' | 'server' | 'bad-request'

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly kind: ApiErrorKind,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

const MAX_CONCURRENT = 3
const MAX_RETRIES = 3
const TIMEOUT_MS = 20_000
let active = 0
const waiting: (() => void)[] = []

async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= MAX_CONCURRENT) await new Promise<void>((resolve) => waiting.push(resolve))
  active++
  try {
    return await fn()
  } finally {
    active--
    waiting.shift()?.()
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function fetchWithTimeout(url: string) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    return await fetch(url, { headers: { Accept: 'application/json' }, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

export async function apiGet<T = unknown>(path: string): Promise<T> {
  const base = getApiBase()
  let lastError: ApiError | null = null
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    let res: Response
    try {
      res = await withSlot(() => fetchWithTimeout(`${base}${path}`))
    } catch {
      lastError = new ApiError('Could not reach the market data service. Check your connection.', 0, 'network')
      if (attempt < 1) {
        await sleep(800)
        continue
      }
      throw lastError
    }
    if (res.ok) return (await res.json()) as T
    if (res.status === 404) throw new ApiError('Not listed on CoinGecko', 404, 'not-found')
    if (res.status === 429) {
      lastError = new ApiError('CoinGecko rate limit reached. Give it a minute and retry.', 429, 'rate-limit')
      const retryAfter = Number(res.headers.get('Retry-After'))
      const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 30) * 1000 : 1500 * 2 ** attempt
      if (attempt < MAX_RETRIES) {
        await sleep(wait)
        continue
      }
      throw lastError
    }
    if (res.status >= 500) {
      lastError = new ApiError(`Market data service error (${res.status}).`, res.status, 'server')
      if (attempt < 1) {
        await sleep(1000)
        continue
      }
      throw lastError
    }
    throw new ApiError(`Request rejected (${res.status}).`, res.status, 'bad-request')
  }
  throw lastError ?? new ApiError('Request failed', 0, 'network')
}

export function describeError(error: unknown): string {
  if (error instanceof ApiError) return error.message
  if (error instanceof Error) {
    if (/429|Too Many Requests/i.test(error.message)) return 'RPC rate limit reached. Pull to refresh in a moment.'
    if (/Network request failed|fetch failed/i.test(error.message))
      return 'Network error – could not reach the Solana RPC.'
    return error.message
  }
  return 'Something went wrong'
}
