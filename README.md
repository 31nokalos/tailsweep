<p align="center">
  <img src="assets/images/logo-512.png" width="96" alt="TailSweep logo" />
</p>

# TailSweep

**The long-tail health check for your Solana Mobile wallet.** TailSweep grades every token you hold with
CoinGecko on-chain data, tells you how much of each position you could realistically sell, and sweeps the dead
ones in a single wallet approval, burning them and closing their accounts to get the rent SOL back.

**⬇️ [Download the Android APK](https://github.com/31nokalos/tailsweep/releases/latest)** · **▶️ [Watch the 2-minute demo](https://youtube.com/shorts/1Y8C09pm2vU)**

Built for _Long Tail – Seeker Mobile Apps with CoinGecko Data_. Native Android (Expo / React Native), scaffolded
from the official Solana Mobile `expo-kit-wallet` template, with Mobile Wallet Adapter for connecting and signing.

## Why

Every active Solana wallet collects a long tail: airdrop spam, dead memecoins and dust. Each token account locks
about **0.00204 SOL** of rent, and many positions can't actually be sold. Wallets show them as a flat list. TailSweep
answers three questions:

1. **What is all this?** Every token gets a grade from live CoinGecko market data.
2. **Can I even sell it?** An exit check estimates the price impact of selling the whole position into its top pool.
3. **How do I get rid of it?** Burn the dead tokens and close their accounts with one wallet approval. The rent comes back to you.

## Screenshots

| Wallet health (read-only, mainnet)                                | Token detail: chart and exit check                             | Sweep confirmation                                              | Sweep result                                                    | Signed health report (0 SOL)                                           |
| ----------------------------------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------- |
| <img src="docs/screenshots/02-readonly-health.png" width="180" /> | <img src="docs/screenshots/14-token-detail.png" width="180" /> | <img src="docs/screenshots/06-sweep-confirm.png" width="180" /> | <img src="docs/screenshots/08-sweep-success.png" width="180" /> | <img src="docs/screenshots/12-signed-health-report.png" width="180" /> |

## Features

- **Welcome / Connect.** Connect with Mobile Wallet Adapter (Devnet by default), or **analyze any address**
  read-only on mainnet, with a one-tap sample wallet.
- **Wallet health.** Token value in USD, a 0–100 health score, a grade breakdown, and **reclaimable rent in SOL and USD**
  (SOL price from CoinGecko). Tokens are grouped as:
  - **Healthy**: priced, 24h volume ≥ $10k **and** liquidity ≥ $50k
  - **Thin**: priced, but below either threshold
  - **Dust**: position worth < $0.50
  - **Dead / unknown**: no CoinGecko market, or zero 24h volume
  - **Empty**: zero balance, so closing the account only returns rent
  - **Unchecked**: market data couldn't be loaded (rate limit, network); _never_ auto-selected
- **Token detail.** Price, market cap / FDV, 24h volume, liquidity (sum of the listed pools' reserves, labelled with
  the number of pools), top pools (DEX, pair, reserve, volume), a 7-day price
  chart from the top pool's 4h OHLCV candles, and an **exit check** with a traffic light:
  impact ≈ _v / (R/2 + v)_ (constant product; _v_ = position, _R_ = top-pool reserve), plus "sellable at ≤ 1% impact".
- **Sweep.** Pre-selects only dead, dust and empty accounts (never healthy, thin or unchecked tokens, and never a "dead"
  token still quoted at ≥ $1; on mainnet never a balance without a price, and never an NFT or soulbound token). The RPC's
  genesis hash is checked against the selected network before anything is built. Every transaction is simulated first. Then a strong confirmation ("Burning is permanent",
  value forfeited, rent returned). All batches are signed in **one** MWA request, and the results come with
  Solana Explorer and Solscan links (with the cluster parameter). Handles SPL Token **and Token-2022**, wrapped SOL
  (close only, never burned), frozen accounts, foreign close authorities and withheld transfer fees. If simulation shows
  that one account can't be closed (e.g. it was frozen after the list loaded), that account is skipped and reported, and
  the rest of the sweep goes ahead. Anything not recommended, including "Burn & close" from a token's detail page,
  needs an explicit "Select anyway".
- **Never-burn list.** Wrapped SOL, USDC, USDT, the Seeker Genesis Token group mint and the wallet's own **Seeker Genesis
  Tokens** (detected on-chain with `@solana-mobile/skr-genesis-token`; each SGT is its own Token-2022 mint) are never
  burned. Accounts holding them can only be closed when already empty. This is enforced in the selection UI _and_ in the
  transaction builder ([`src/lib/never-burn.ts`](src/lib/never-burn.ts)).
- **Signed health report.** Sign a human-readable snapshot (wallet, time, score, grade counts, reclaimable rent,
  "Data provided by CoinGecko") with `signMessages`. It's verified on-device and can be shared or copied. It proves wallet
  ownership, **costs nothing and works with 0 SOL**. If the wallet answers with a different account than the one shown
  (Fake Wallet does this after a network switch), nothing is signed and the app says so instead of failing silently.
- **Reclaimable rent that adds up.** The card says exactly which accounts it counts ("from 33 pre-selected accounts
  (7 dead · 15 dust · 11 empty)") and which dead/dust accounts it leaves out and why ("294 have no price data, 3 look like
  NFTs …"), so the numbers match the grade counts.
- **Devnet fee sponsor (0 SOL demo).** On devnet the TailSweep proxy creates demo junk for your wallet and pays the
  network fee of your sweep, so the full flow works with an empty test wallet. Details and safety model
  [below](#devnet-fee-sponsor-what-is-sponsored-and-why-its-safe). Mainnet is always user-paid.
- **Demo junk creator (devnet).** One tap creates 5 worthless test tokens and 3 empty token accounts in your wallet
  (sponsored on devnet: no SOL and no wallet approval needed; on a local validator the wallet pays and approves once).
- **Untrusted metadata handling.** Names of tokens that CoinGecko doesn't list as a coin are marked _unverified_,
  truncated, stripped of zero-width and RTL-override characters, and lightly profanity-masked.
- **Seeker touches.** Shows the wallet's `.skr` domain and a "Seeker verified" badge (Seeker Genesis Token).
- Dark UI, skeleton loaders, pull-to-refresh, empty and error states, 429 retry with backoff, and CoinGecko attribution on
  every screen that shows its data.

## Try it (judges)

1. **[Download the APK (v1.0.3)](https://github.com/31nokalos/tailsweep/releases/download/v1.0.3/tailsweep-v1.0.3-release.apk)**
   ([all releases](https://github.com/31nokalos/tailsweep/releases)) and install it on an Android device or emulator
   (Android 7.0+ / API 24+, arm64-v8a or x86_64): `adb install tailsweep-v1.0.3-release.apk`. If 1.0.0 or 1.0.1 is
   installed, **uninstall it first** (`adb uninstall app.tailsweep`): the signing key changed in 1.0.2. 1.0.2 updates in place.
2. Install a Mobile Wallet Adapter wallet. For testing, use **Fake Wallet**
   (`fakewallet-debug.apk` from the [MWA releases](https://github.com/solana-mobile/mobile-wallet-adapter/releases),
   or `npx solana-mobile@latest device install fakewallet`).
3. Open TailSweep and tap **Analyze any address → Sample wallet** to see real CoinGecko data on mainnet (grades,
   logos, prices, token detail with chart, pools and exit check). No wallet needed.
4. Go back and tap **Connect wallet**, then approve in Fake Wallet. The network is **Devnet** by default. (The 🔍 icon
   brings you back to "Analyze any address" without disconnecting.)
5. **Everything works with 0 SOL:**
   - **Sign health report** → approve. The signed, verified report appears and can be shared or copied.
   - **Create demo junk (free, sponsored)** → the devnet fee sponsor creates 5 worthless tokens and 3 empty accounts in
     your wallet and pays their rent. No approval needed. Pull to refresh if they don't show up right away.
   - **Review sweep → Sweep 8 accounts → I understand → Sign in wallet** → approve in Fake Wallet. The banner says
     **"Fees sponsored on devnet"**; the sponsor pays the network fee, you sign. The accounts disappear and the result shows
     your SOL balance going **from 0 to ≈ 0.0163 SOL** of reclaimed rent, with Solana Explorer / Solscan links.
6. The sponsor is a shared devnet wallet ([`HcJPCgPSGjbhhM7LYN98wba52zTRjEWjjvCUxYqeuDb9`](https://explorer.solana.com/address/HcJPCgPSGjbhhM7LYN98wba52zTRjEWjjvCUxYqeuDb9?cluster=devnet)); the app reads its balance live. If it shows **"Sponsor out of funds"**, the shared devnet sponsor ran dry: request free devnet SOL for your
   address at [faucet.solana.com](https://faucet.solana.com) (≈ 0.03 SOL is enough) and the same buttons work user-paid
   (or send the sponsor some devnet SOL – anyone can top it up).

Devnet test tokens have no CoinGecko market, so they correctly show up as _Dead / unknown_. For real market data, use the
read-only mode on a mainnet address.

## Devnet fee sponsor: what is sponsored and why it's safe

Free devnet SOL got hard to come by (the RPC airdrop is closed, faucets want a GitHub login), so a judge with a fresh
Fake Wallet couldn't try a sweep. On **devnet only**, the TailSweep proxy now holds a dedicated sponsor keypair (a
Worker secret, never in this repo or the APK; it only ever holds devnet SOL) and offers two things:

| Endpoint                     | What the sponsor pays                                                                                                                       | What you sign                              |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `POST /v1/sponsor/demo-junk` | Rent + fee to create token accounts **for you** for 8 shared, worthless demo mints (5 with a balance, 3 empty). The mints are created once. | Nothing                                    |
| `POST /v1/sponsor/sweep`     | Only the **network fee** of your burn/close transaction (it's the fee payer). The reclaimed rent goes to you.                               | The sweep, in your wallet (MWA), as always |

Why it can't be abused to make the sponsor pay for anything else ([`proxy/src/sponsor-validate.ts`](proxy/src/sponsor-validate.ts),
tests in [`proxy/src/__tests__/`](proxy/src/__tests__)):

- The proxy parses the raw transaction itself (legacy / v0, no lookup tables, no trailing bytes) and co-signs only if it is
  exactly: optional capped ComputeBudget + Token/Token-2022 `Burn`/`BurnChecked`/`CloseAccount`; two signers (sponsor =
  fee payer, you); **every** token instruction authorised by you, **every** closed account's rent paid to you, every
  burned account also closed; the **sponsor appears in no instruction** at all (no transfer, no authority, no rent
  destination); priority fee ≤ 10,000 µ-lamports/CU. So the most the sponsor can ever lose per transaction is its fee.
- Your Ed25519 signature over the exact message bytes is verified before the sponsor signs; the app then checks the
  co-signed transaction is byte-for-byte what your wallet signed before sending it.
- Per-wallet, per-IP and global daily caps (KV) bound the total spend; the app reads the sponsor's balance itself and
  shows an honest "Sponsor out of funds" state.
- **Mainnet is untouched:** the app never asks for sponsorship unless the wallet's RPC reports the devnet genesis hash,
  mainnet sweeps are always built with your wallet as fee payer, and the sponsor key has no mainnet SOL to pay with.
- An independent adversarial review tried to make the sponsor pay for something else, drain it or sign for mainnet;
  its findings were fixed before release (see the 1.0.3 notes).

## dApp Store readiness

TailSweep is **ready to submit** to the Solana dApp Store, but **not published** (publishing mints a publisher/App/Release
NFT on mainnet and needs a funded, KYC'd publisher account). Prepared and verified:

- Release APK signed with a dedicated release key (`CN=TailSweep`, SHA-256
  `CE:3E:F9:82:D4:21:CC:8F:60:28:94:C7:F9:4B:54:8C:9E:52:70:C3:A0:16:CE:DE:A0:4A:53:AB:78:05:BD:4A`), not the debug key;
  APK (not AAB) with arm64-v8a, `versionCode 4` / `versionName 1.0.3`.
- Store listing texts, release notes and review notes ([`publishing/store-listing.yaml`](publishing/store-listing.yaml)),
  icon 512×512, banner 1200×600, feature graphic 1200×1200 and six 1080×2400 screenshots
  ([`publishing/media/`](publishing/media)).
- [Privacy policy](publishing/PRIVACY.md), [terms of use](publishing/TERMS.md), MIT [license](LICENSE).

Checklist and the remaining (paid) steps: [`publishing/README.md`](publishing/README.md).

## What's new in 1.0.3

- **The judge path works at 0 SOL:** devnet fee sponsorship for demo junk and sweeps ([details](#devnet-fee-sponsor-what-is-sponsored-and-why-its-safe)).
  Mainnet stays fully user-paid and unchanged.
- **Verified wallet identity:** the MWA identity is now `https://tailsweep-api.zuhause-server.workers.dev`, which serves
  `/.well-known/assetlinks.json` for `app.tailsweep` with the release certificate, so wallets can verify the app (Fake
  Wallet no longer shows "Verification failed").
- **Signed report after a network switch:** if the wallet answers with a different account, TailSweep says so (and shows
  that account) instead of silently dropping the report.
- **Reclaimable rent explained:** pre-selected accounts by grade, and the dead/dust accounts left out by reason.
- **Liquidity fixed:** "Liquidity (all pools)" used CoinGecko's token-side `total_reserve_in_usd`, which can be smaller
  than one pool's full reserve (VINE: $861K vs a $1.20M top pool). The token page now sums the listed pools' reserves
  (same basis as the pool list) and says how many pools that is.
- Offline / RPC errors show an unknown score ("—") instead of "100 Excellent"; 🔍 opens "Analyze any address" while
  connected; the sample-wallet card no longer hard-codes an account count; CoinGecko attribution uses the official logo and
  wording from the CoinGecko attribution guide ("Data powered by" + logo / "Data provided by CoinGecko").

## What's new in 1.0.2

- **Signed with the dedicated TailSweep release key** instead of the Android debug key (required by the dApp Store).
  **Uninstall 1.0.0/1.0.1 before installing 1.0.2**: the signing key changed, so Android won't install it as an update.
- Release signing via an Expo config plugin ([`plugins/with-release-signing.js`](plugins/with-release-signing.js)) so it
  survives `expo prebuild`; version 1.0.2 (`versionCode 3`).
- dApp Store publishing kit in [`publishing/`](publishing). No changes to the app's features, sweep/burn logic or wallet
  code.

## How CoinGecko API is used

All CoinGecko calls go through a tiny Cloudflare Worker proxy ([`proxy/`](proxy/src/index.ts)), so **no API key ships
in the APK**. The key lives only in the Worker (`CG_PRO_KEY` or `CG_DEMO_KEY` secret). The proxy validates input, caches
responses at the edge (60–300 s) and passes 404 and 429 through so the app can react.

| Proxy endpoint                                                         | CoinGecko API                                                                                               | Used in the app for                                                                                                                                                                                                                               |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /v1/tokens?addresses=<≤30 mints>`                                 | On-chain **Tokens Data by Addresses** `/onchain/networks/solana/tokens/multi/{addresses}?include=top_pools` | Wallet health: name, symbol, logo, **price, FDV, market cap, 24h volume, total reserve**, top pool (24h change). Batched in chunks of 30 and cached with React Query. Drives grading, health score, values, "value forfeited" and the exit check. |
| `GET /v1/pools/:mint`                                                  | On-chain **Top Pools by Token Address** `/onchain/networks/solana/tokens/{mint}/pools`                      | Token detail: top pools list (DEX, pair, reserve, volume) and the reserve for the exit check.                                                                                                                                                     |
| `GET /v1/ohlcv/:pool?timeframe=hour&aggregate=4&limit=42&token=<mint>` | On-chain **Pool OHLCV** `/onchain/networks/solana/pools/{pool}/ohlcv/hour`                                  | Token detail: 7-day price chart (4h candles, priced in the token itself even when it's the pool's quote token).                                                                                                                                   |
| `GET /v1/sol`                                                          | **Simple Price** `/simple/price?ids=solana&vs_currencies=usd&include_24hr_change=true`                      | Reclaimable rent and sweep results in USD.                                                                                                                                                                                                        |
| `GET /v1/trending`                                                     | On-chain **Trending Pools**                                                                                 | Available in the proxy; not shown in the app UI.                                                                                                                                                                                                  |

The app limits concurrency (3 requests at a time), retries 429s with backoff (honouring `Retry-After`) and caps lookups
at 360 mints per wallet. Tokens it couldn't check are marked _Unchecked_ and never auto-selected. Attribution follows the
[CoinGecko attribution guide](https://brand.coingecko.com/resources/attribution-guide): the CoinGecko logo with "Data
powered by", linked to coingecko.com, next to the data on every screen that shows it (wallet health, token detail, sweep,
settings, welcome / analyze).

Code: [`src/data/api.ts`](src/data/api.ts) (client), [`src/lib/coingecko.ts`](src/lib/coingecko.ts) (parsers),
[`src/features/portfolio/`](src/features/portfolio) (queries), [`src/lib/grading.ts`](src/lib/grading.ts),
[`src/lib/price-impact.ts`](src/lib/price-impact.ts).

## How Solana Mobile is used

- **Mobile Wallet Adapter** via `@wallet-ui/react-native-kit` (template stack, `@solana/kit`):
  - `connect` (MWA `authorize`) with app identity _TailSweep_ (`https://tailsweep-api.zuhause-server.workers.dev`,
    verifiable through its Digital Asset Links file) on the selected cluster (Devnet default, Mainnet, and a
    dev-only Localnet in debug builds); `disconnect` deauthorizes.
  - **`signTransactions`** signs _all_ sweep batches in one wallet round-trip. TailSweep then sends them through its own
    RPC and confirms them against the blockhash's `lastValidBlockHeight`, so the same code works on devnet, mainnet and a
    local validator ([`src/features/sweep/execute-sweep.ts`](src/features/sweep/execute-sweep.ts)).
  - **`signMessages`** signs the wallet health report. The Ed25519 signature is verified on-device with
    `@solana/kit` `verifySignature` ([`src/features/report/`](src/features/report)).
  - On devnet, sweeps can be fee-sponsored: the sponsor is the fee payer, the wallet still signs every sweep via
    `signTransactions`. Without the sponsor (localnet), the demo-junk creator sends partially-signed transactions (fresh
    mint keypairs sign locally) and the wallet adds the fee payer signature.
- **Token program instructions** ([`src/lib/sweep.ts`](src/lib/sweep.ts), built with `@solana-program/token`):
  for each selected account, `Burn` (full balance, skipped for empty and wrapped-SOL accounts) and then `CloseAccount`
  (destination = owner), using the account's own program id (`Tokenkeg…` or `Tokenz…` Token-2022). Batches hold at most
  8 accounts (~1,000 bytes, below the 1,232-byte limit) and are pre-flighted with `simulateTransaction`. Errors are
  mapped back to the offending token.
- Token accounts are read with `getTokenAccountsByOwner` (jsonParsed) for both token programs.
- Seeker: `.skr` primary domain (`@solana-mobile/skr-domain`) and Seeker Genesis Token check
  (`@solana-mobile/skr-genesis-token`) on the connected wallet.

## Architecture

```
┌──────────── Android app (Expo SDK 58 / RN 0.88, expo-router) ─────────────┐
│ screens: welcome · wallet health · token detail · sweep · settings         │
│ React Query ── src/data/api.ts ──────────────► TailSweep proxy (Worker)    │
│      │                                          └─► CoinGecko API (key)    │
│      └──── @solana/kit RPC (getTokenAccountsByOwner, simulate, send) ─────►│ Solana RPC
│ @wallet-ui/react-native-kit ── Mobile Wallet Adapter ──► wallet app       │
└────────────────────────────────────────────────────────────────────────────┘
```

- `src/lib/`: pure, unit-tested logic: grading and health score, price impact, CoinGecko parsers, token-account
  parsing, sweep transaction builder, error mapping, report text, demo-junk builder, formatting.
- `src/features/`: data hooks and feature UI (portfolio, sweep, report, demo, wallet, cluster).
- `src/screens/`, `src/app/`: screens and routes. `src/ui/`: design system (cards, chips, skeletons, charts in
  `react-native-svg`).
- `proxy/`: Cloudflare Worker, deployed separately (`npx wrangler deploy`). Set the key with
  `npx wrangler secret put CG_DEMO_KEY` (or `CG_PRO_KEY`). The devnet sponsor needs `SPONSOR_SECRET` (a devnet-only
  keypair, JSON byte array) and the `SPONSOR_KV` namespace for rate limits. It needs no RPC (public Solana RPCs block
  Workers); for local testing, `SPONSOR_RPC_URL=http://127.0.0.1:8899` + `SPONSOR_CLUSTER=localnet` also enable genesis
  checks and simulation. `node proxy/scripts/sponsor-e2e.mjs <api> <rpc>` runs the 0-SOL flow end to end.

## Development

```bash
npm install
cp .env.example .env            # optional: EXPO_PUBLIC_API_BASE (defaults to the hosted proxy)
npx expo prebuild -p android
npm run android                 # dev client; or: npx expo start --dev-client
npm test                        # jest (grading, price impact, parsers, tx building, report, …)
npm run typecheck && npm run lint:check
```

Local end-to-end setup used during development: `solana-test-validator`, the proxy via `npx wrangler dev --port 8790`, and
`adb reverse tcp:8899 tcp:8899`, `adb reverse tcp:8900 tcp:8900` and `adb reverse tcp:8790 tcp:8790`, with
`EXPO_PUBLIC_API_BASE=http://localhost:8790` in `.env.development.local` (debug builds only; release builds block
cleartext HTTP). Junk tokens for testing come from the in-app **Create demo junk tokens** button, which also works on the
local validator.

Release APK. The release build is signed with the keystore given in `TAILSWEEP_UPLOAD_STORE_FILE`,
`TAILSWEEP_UPLOAD_KEY_ALIAS`, `TAILSWEEP_UPLOAD_STORE_PASSWORD` (and optionally `TAILSWEEP_UPLOAD_KEY_PASSWORD`), as
environment variables or Gradle properties in `~/.gradle/gradle.properties`. Without them it falls back to the debug key
(fine for local testing, rejected by the dApp Store). Details: [`publishing/README.md`](publishing/README.md).

```bash
npx expo prebuild -p android   # applies plugins/with-release-signing.js
cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a,x86_64
# → android/app/build/outputs/apk/release/app-release.apk
```

## Environment

`.env.example`:

```
EXPO_PUBLIC_API_BASE=https://tailsweep-api.zuhause-server.workers.dev
```

Only the proxy URL is configured in the app. The CoinGecko key is a Worker secret. The API base can also be overridden
at runtime in Settings → Market data.

## How it was built

TailSweep was built with heavy AI assistance (Claude, an AI coding assistant) and checked by an independent AI safety review of the burn/close logic. Every feature was tested end to end on an Android emulator with Fake Wallet (devnet and a local validator); see `src/lib/__tests__` for the unit tests.

## License

MIT © TailSweep contributors. See [LICENSE](LICENSE). Scaffolded from the Solana Mobile `expo-kit-wallet` template
(Apache-2.0); see [third_party/](third_party/).

Data provided by [CoinGecko](https://www.coingecko.com/?utm_source=tailsweep&utm_medium=referral).
