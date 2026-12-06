# TailSweep Privacy Policy

_Effective: 6 December 2026 · applies to the TailSweep Android app (package `app.tailsweep`), version 1.0.3 and later._

**Short version:** TailSweep has no user accounts, no analytics, no ads, no crash reporting and no tracking SDKs. The
developer does not collect, store or sell personal data. To work, the app has to talk to a Solana RPC node and to a
small market-data proxy; this page lists exactly what goes where.

## 1. What leaves your device

| Destination                                                                                                                                                                                                | What is sent                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Why                                                                                                                                                                                |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Solana RPC node** of the selected network. Defaults: `https://api.devnet.solana.com` (Devnet, the default) and `https://api.mainnet-beta.solana.com` (Mainnet), or a custom RPC URL you add in Settings. | The wallet address being analyzed (your connected wallet, or an address you typed in read-only mode), requests for its token accounts and SOL balance, and, when you approve them in your wallet, the sweep / demo transactions for simulation and submission.                                                                                                                                                                                                                                                                                                                            | Reading balances and token accounts; simulating and sending transactions you signed.                                                                                               |
| **Solana Mainnet RPC** (`https://api.mainnet-beta.solana.com`), regardless of the selected network                                                                                                         | The connected wallet's address.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Looking up its `.skr` domain and whether it holds a Seeker Genesis Token.                                                                                                          |
| **TailSweep API proxy** (`https://tailsweep-api.zuhause-server.workers.dev`, a Cloudflare Worker run by the developer; the URL can be changed in Settings → Market data)                                   | Token **mint** addresses (up to 30 per request), liquidity-pool addresses, and requests for the SOL price. **Your wallet address is not sent to the proxy** – except on **devnet**, when you use the free demo features: tapping “Create demo junk” sends your devnet wallet address, and a sponsored sweep sends the wallet-signed devnet transaction (which contains your address), so the proxy's devnet fee sponsor can create demo tokens for you or pay the network fee. Per-wallet and per-IP counters for these devnet requests are kept for at most 48 hours to rate-limit them. | The proxy forwards these requests to the CoinGecko API (so no API key ships in the app) and caches the responses for 1–5 minutes. It does not log, store or forward anything else. |
| **CoinGecko image servers** (logo URLs returned by CoinGecko)                                                                                                                                              | Ordinary image requests for token logos.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Showing token logos.                                                                                                                                                               |

Like any internet request, these services see your device's IP address and technical request data. The proxy runs on
Cloudflare, which processes such data as its infrastructure provider
([Cloudflare privacy policy](https://www.cloudflare.com/privacypolicy/)); CoinGecko and the RPC providers have their own
policies ([CoinGecko](https://www.coingecko.com/en/privacy), [Solana Foundation](https://solana.com/privacy-policy)).

**Blockchain data is public.** Wallet addresses, token balances and every transaction you sign are recorded on the public
Solana blockchain and can be seen by anyone. TailSweep cannot change or delete on-chain data.

## 2. Your wallet

TailSweep never sees or stores your private keys or seed phrase. It connects to your wallet app through Mobile Wallet
Adapter, on your device; every transaction and message is shown to you and signed **in your wallet app**, only after you
approve it. Your wallet app has its own privacy policy.

## 3. What is stored on your device

Kept locally in the app's private storage (never uploaded by TailSweep): the selected network and any custom RPC URL,
an optional market-data proxy URL override, the last five addresses you analyzed in read-only mode, and the wallet
connection state (address and authorization token from your wallet). Clearing the app's storage or uninstalling the
app removes all of it.

The **signed health report** is created on the device and only leaves it if you tap **Share / copy** and choose where
to send it.

## 4. Permissions

The APK requests `INTERNET` (for the requests above) and `VIBRATE`. Legacy storage permissions
(`READ/WRITE_EXTERNAL_STORAGE`, Android 12 and older only) are declared by the Expo framework defaults; TailSweep does
not read or write your files.

## 5. Links

Explorer, Solscan, faucet and CoinGecko links open in your browser; those sites have their own policies.

## 6. Children

TailSweep is not directed at children under 13 (or the minimum age in your country) and does not knowingly process
their data.

## 7. Changes and contact

Changes to this policy are published in this file in the public repository
(<https://github.com/31nokalos/tailsweep/blob/main/publishing/PRIVACY.md>), with the history visible in git.
Questions: open an issue at <https://github.com/31nokalos/tailsweep/issues>.
