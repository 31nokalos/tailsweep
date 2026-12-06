// TailSweep API proxy: keeps the CoinGecko key out of the APK, caches responses.
// Data source: CoinGecko API (onchain / GeckoTerminal endpoints + simple price).
export interface Env {
  CG_PRO_KEY?: string; // Analyst / paid plan key
  CG_DEMO_KEY?: string; // free Demo plan key
}

const SOLANA_ADDR = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const TTL: Record<string, number> = { tokens: 60, pools: 120, ohlcv: 300, sol: 60, trending: 300 };

function upstream(env: Env, path: string, onchain: boolean) {
  if (env.CG_PRO_KEY) return { url: `https://pro-api.coingecko.com/api/v3${onchain ? "/onchain" : ""}${path}`, headers: { "x-cg-pro-api-key": env.CG_PRO_KEY } };
  if (env.CG_DEMO_KEY) return { url: `https://api.coingecko.com/api/v3${onchain ? "/onchain" : ""}${path}`, headers: { "x-cg-demo-api-key": env.CG_DEMO_KEY } };
  // Keyless fallback for development: GeckoTerminal (CoinGecko's on-chain API) / public CoinGecko.
  if (onchain) return { url: `https://api.geckoterminal.com/api/v2${path}`, headers: { Accept: "application/json;version=20230203" } };
  return { url: `https://api.coingecko.com/api/v3${path}`, headers: {} as Record<string, string> };
}

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...cors, ...extra } });
}

async function cached(req: Request, ctx: ExecutionContext, ttl: number, fetcher: () => Promise<Response>) {
  const cache = caches.default;
  const key = new Request(new URL(req.url).toString(), { method: "GET" });
  const hit = await cache.match(key);
  if (hit) return hit;
  const res = await fetcher();
  if (res.ok) {
    const copy = new Response(res.body, res);
    copy.headers.set("Cache-Control", `public, max-age=${ttl}`);
    ctx.waitUntil(cache.put(key, copy.clone()));
    return copy;
  }
  return res;
}

async function pass(env: Env, path: string, onchain: boolean) {
  const u = upstream(env, path, onchain);
  const r = await fetch(u.url, { headers: { ...u.headers, "User-Agent": "tailsweep-api/1.0" } });
  const text = await r.text();
  if (!r.ok) {
    // 404 = CoinGecko doesn't know this token/pool (a normal answer for long-tail junk), 429 = rate limit.
    const status = r.status === 429 ? 429 : r.status === 404 ? 404 : 502;
    const extra: Record<string, string> = {};
    const retryAfter = r.headers.get("Retry-After");
    if (status === 429 && retryAfter) extra["Retry-After"] = retryAfter;
    return json({ error: "upstream", status: r.status, detail: text.slice(0, 300) }, status, extra);
  }
  return new Response(text, { status: 200, headers: { "Content-Type": "application/json", ...cors, "X-Data-Source": "CoinGecko" } });
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    if (req.method !== "GET") return json({ error: "method" }, 405);
    const url = new URL(req.url);
    const parts = url.pathname.split("/").filter(Boolean); // ["v1", route, ...]
    if (parts[0] !== "v1") {
      return json({ name: "tailsweep-api", data: "Powered by CoinGecko API", keyMode: env.CG_PRO_KEY ? "pro" : env.CG_DEMO_KEY ? "demo" : "keyless" });
    }
    const route = parts[1];
    try {
      switch (route) {
        case "tokens": {
          // /v1/tokens?addresses=a,b,c  (max 30) -> token data incl. price, volume, reserve, top pool
          const list = (url.searchParams.get("addresses") || "").split(",").map((s) => s.trim()).filter(Boolean);
          if (!list.length || list.length > 30 || !list.every((a) => SOLANA_ADDR.test(a))) return json({ error: "addresses: 1-30 base58 mint addresses" }, 400);
          const uniq = [...new Set(list)].sort();
          return cached(new Request(`${url.origin}/v1/tokens?addresses=${uniq.join(",")}`), ctx, TTL.tokens, () =>
            pass(env, `/networks/solana/tokens/multi/${uniq.join(",")}?include=top_pools`, true));
        }
        case "pools": {
          const addr = parts[2];
          if (!addr || !SOLANA_ADDR.test(addr)) return json({ error: "mint" }, 400);
          return cached(req, ctx, TTL.pools, () => pass(env, `/networks/solana/tokens/${addr}/pools?page=1`, true));
        }
        case "ohlcv": {
          const pool = parts[2];
          const tf = url.searchParams.get("timeframe") || "hour";
          const agg = url.searchParams.get("aggregate") || "4";
          const limit = Math.min(Number(url.searchParams.get("limit") || "42"), 200);
          // token=base|quote|<mint>: which side of the pool to quote prices for (default base)
          const token = url.searchParams.get("token") || "base";
          if (!pool || !SOLANA_ADDR.test(pool) || !["day", "hour", "minute"].includes(tf) || !/^\d{1,2}$/.test(agg)) return json({ error: "params" }, 400);
          if (!(token === "base" || token === "quote" || SOLANA_ADDR.test(token))) return json({ error: "token" }, 400);
          return cached(req, ctx, TTL.ohlcv, () => pass(env, `/networks/solana/pools/${pool}/ohlcv/${tf}?aggregate=${agg}&limit=${limit}&token=${token}`, true));
        }
        case "sol": {
          return cached(req, ctx, TTL.sol, () => pass(env, `/simple/price?ids=solana&vs_currencies=usd&include_24hr_change=true`, false));
        }
        case "trending": {
          return cached(req, ctx, TTL.trending, () => pass(env, `/networks/solana/trending_pools?page=1`, true));
        }
        default:
          return json({ error: "not found" }, 404);
      }
    } catch (e) {
      return json({ error: "internal", detail: String(e).slice(0, 200) }, 500);
    }
  },
};
