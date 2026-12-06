import { applyQuota, SponsorLimiter } from '../limiter'

/** In-memory Durable Object state with a real mutex for blockConcurrencyWhile and async storage. */
function fakeState() {
  const data = new Map<string, unknown>()
  let chain: Promise<unknown> = Promise.resolve()
  const tick = () => new Promise((r) => setTimeout(r, Math.random() * 3))
  return {
    blockConcurrencyWhile<T>(fn: () => Promise<T>): Promise<T> {
      const run = chain.then(fn)
      chain = run.catch(() => undefined)
      return run
    },
    storage: {
      async deleteAll() {
        await tick()
        data.clear()
      },
      async get(k: string | string[]) {
        await tick()
        if (Array.isArray(k)) return new Map(k.filter((x) => data.has(x)).map((x) => [x, data.get(x)]))
        return data.get(k)
      },
      async put(k: string | Record<string, unknown>, v?: unknown) {
        await tick()
        if (typeof k === 'string') data.set(k, v)
        else for (const [a, b] of Object.entries(k)) data.set(a, b)
      },
    },
  }
}

const take = (l: SponsorLimiter, buckets: unknown, day = '2026-12-06') =>
  l
    .fetch(new Request('https://limiter/take', { body: JSON.stringify({ buckets, day }), method: 'POST' }))
    .then((r) => r.json() as Promise<{ hit: string | null }>)

describe('applyQuota', () => {
  it('is all-or-nothing and honours costs', () => {
    const cur = new Map([['a', 2]])
    expect(applyQuota(cur, [{ key: 'a', limit: 3 }]).hit).toBeNull()
    expect(
      applyQuota(cur, [
        { key: 'b', limit: 5 },
        { key: 'a', limit: 2 },
      ]).hit?.key,
    ).toBe('a')
    expect(applyQuota(new Map(), [{ cost: 600, key: 'budget', limit: 500 }]).hit?.key).toBe('budget')
  })
})

describe('SponsorLimiter durable object', () => {
  it('holds the cap under 30 parallel requests', async () => {
    const limiter = new SponsorLimiter(fakeState() as never)
    const results = await Promise.all(
      Array.from({ length: 30 }, () =>
        take(limiter, [
          { key: 'sweep:o:X', limit: 15 },
          { key: 'all', limit: 100 },
        ]),
      ),
    )
    expect(results.filter((r) => r.hit === null)).toHaveLength(15)
  })

  it('enforces a lamport budget across request types and resets on a new day', async () => {
    const limiter = new SponsorLimiter(fakeState() as never)
    const demo = [{ cost: 16_319_240, key: 'budget', limit: 50_000_000 }]
    const r = await Promise.all(Array.from({ length: 5 }, () => take(limiter, demo)))
    expect(r.filter((x) => x.hit === null)).toHaveLength(3)
    expect((await take(limiter, demo, '2026-12-07')).hit).toBeNull()
  })
})

describe('limiter day handling', () => {
  it('never resets backwards', async () => {
    const limiter = new SponsorLimiter(fakeState() as never)
    expect((await take(limiter, [{ key: 'a', limit: 1 }], '2026-12-07')).hit).toBeNull()
    expect((await take(limiter, [{ key: 'a', limit: 1 }], '2026-12-06')).hit).toBe('__stale-day')
    expect((await take(limiter, [{ key: 'a', limit: 1 }], '2026-12-07')).hit).toBe('a')
  })
})
