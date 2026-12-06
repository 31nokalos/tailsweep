/**
 * Atomic daily quotas for the devnet sponsor. One Durable Object instance ("global") holds all counters,
 * and every request runs inside blockConcurrencyWhile, so parallel bursts can't overshoot a cap
 * (KV's read-then-write could). Counters reset when the UTC day changes.
 */
export interface Bucket {
  key: string
  limit: number
  /** Amount to add (requests: 1; budgets: lamports). Default 1. */
  cost?: number
}

/** Pure decision: which bucket (if any) would be exceeded, else the new values to store. */
export function applyQuota(
  current: ReadonlyMap<string, number>,
  buckets: readonly Bucket[],
): { hit: Bucket; next?: undefined } | { hit: null; next: Map<string, number> } {
  const next = new Map<string, number>()
  for (const b of buckets) {
    const cost = b.cost ?? 1
    const now = next.get(b.key) ?? current.get(b.key) ?? 0
    if (now + cost > b.limit) return { hit: b }
    next.set(b.key, now + cost)
  }
  return { hit: null, next }
}

interface StorageLike {
  get<T>(keys: string[]): Promise<Map<string, T>>
  get<T>(key: string): Promise<T | undefined>
  put(entries: Record<string, unknown>): Promise<void>
  put(key: string, value: unknown): Promise<void>
  deleteAll(): Promise<void>
}

interface StateLike {
  storage: StorageLike
  blockConcurrencyWhile<T>(fn: () => Promise<T>): Promise<T>
}

export class SponsorLimiter {
  constructor(private readonly state: StateLike) {}

  async fetch(req: Request): Promise<Response> {
    const { buckets, day } = (await req.json()) as { buckets: Bucket[]; day: string }
    if (!Array.isArray(buckets) || typeof day !== 'string') return new Response('bad request', { status: 400 })
    const result = await this.state.blockConcurrencyWhile(async () => {
      const storage = this.state.storage
      const stored = await storage.get<string>('__day')
      // Only ever move forward (a late request from "yesterday" must not wipe today's counters).
      if (!stored || day > stored) {
        await storage.deleteAll()
        await storage.put('__day', day)
      } else if (day < stored) {
        return { hit: '__stale-day' }
      }
      const current = await storage.get<number>(buckets.map((b) => b.key))
      const decision = applyQuota(current, buckets)
      if (decision.hit) return { hit: decision.hit.key }
      await storage.put(Object.fromEntries(decision.next))
      return { hit: null }
    })
    return new Response(JSON.stringify(result), { headers: { 'Content-Type': 'application/json' } })
  }
}
