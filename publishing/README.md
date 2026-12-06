# Solana dApp Store publishing kit

**Status: ready to submit, not published.** Everything that can be prepared without a funded mainnet publisher wallet
is in this folder and in release [v1.0.2](https://github.com/31nokalos/tailsweep/releases/tag/v1.0.2). TailSweep is
**not** listed on the dApp Store yet: no publisher account, App NFT or Release NFT has been created.

Sources (checked 6 Dec 2026): [Submit a new app](https://docs.solanamobile.com/dapp-store/submit-new-app),
[Publishing CLI](https://docs.solanamobile.com/dapp-store/publishing-cli),
[Build and sign an APK](https://docs.solanamobile.com/dapp-store/build-and-sign-an-apk),
[Listing page guidelines](https://docs.solanamobile.com/dapp-store/listing-page-guidelines),
[Publisher policy](https://legal.solanamobile.com/publisher-policy-web),
[solana-mobile/dapp-publishing](https://github.com/solana-mobile/dapp-publishing).

## What's here

| File                                       | Purpose                                                                                                                                                              |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`store-listing.yaml`](store-listing.yaml) | Every Publisher Portal field (name, package, short/long description, release notes, URLs, copyright, media, review notes). Publisher details are `<<placeholders>>`. |
| [`PRIVACY.md`](PRIVACY.md)                 | Privacy policy: exactly what goes over the network (Solana RPC, the CoinGecko proxy, logo images) and what stays on the device.                                      |
| [`TERMS.md`](TERMS.md)                     | Terms of use / copyright (used as the portal's terms link; legacy license/copyright URL).                                                                            |
| [`media/`](media)                          | Store assets (see below). Regenerate with `python3 publishing/tools/make_assets.py <screenshots-dir>` (Pillow).                                                      |

The current tooling no longer uses a `config.yaml`: the listing is entered in the
[Publisher Portal](https://publish.solanamobile.com), and `@solana-mobile/dapp-store-cli` (≥ 1.0.1) only uploads release
APKs for an app that already exists there. `store-listing.yaml` is therefore a copy-paste sheet for the portal, not a
CLI input.

## Readiness checklist

### Ready (verified)

- [x] **Release APK signed with a dedicated release key, not the debug key.** `tailsweep-v1.0.2-release.apk`,
      `apksigner verify --print-certs` → `CN=TailSweep`, certificate SHA-256
      `CE:3E:F9:82:D4:21:CC:8F:60:28:94:C7:F9:4B:54:8C:9E:52:70:C3:A0:16:CE:DE:A0:4A:53:AB:78:05:BD:4A`
      (v2 signature scheme). The key is used only for the dApp Store (TailSweep is not on Google Play).
- [x] APK, not AAB; includes `arm64-v8a` (plus `x86_64` for emulators); package `app.tailsweep`, `versionCode 3`,
      `versionName 1.0.2`; release build (not debuggable), R8-minified, cleartext HTTP blocked.
- [x] Release signing is reproducible: [`plugins/with-release-signing.js`](../plugins/with-release-signing.js) (Expo
      config plugin, survives `expo prebuild`) reads the keystore from `TAILSWEEP_UPLOAD_*` env vars / Gradle properties.
- [x] Smoke-tested on an Android 14 emulator: clean install, launch, welcome screen, Mobile Wallet Adapter connect
      with Fake Wallet, signed health report verified on-device. 98 unit tests pass.
- [x] Icon 512×512 (opaque), banner 1200×600, feature graphic 1200×1200, 6 portrait screenshots 1080×2400 (all same
      size, PNG, < 3 MB each).
- [x] App name (9 chars ≤ 25), short description (50 chars ≤ 50), long description, release notes, review notes.
- [x] Public HTTPS pages: website (this repo), privacy policy, terms of use, license (MIT), copyright.
- [x] Policy fit: no hidden behaviour, no fee, burning clearly disclosed and confirmed before signing; data use
      disclosed in the privacy policy; no user accounts; no webview loading untrusted URLs.

### Remaining: needs the publisher (identity, email, SOL)

These steps cost SOL or need a real identity, so they were deliberately **not** done:

1. [ ] **Signing key custody.** Back up `tailsweep-release.p12` and its password (currently in the developer's macOS
       Keychain) somewhere safe. Every future update must be signed with this exact key; losing it means re-listing
       the app under a new package.
2. [ ] **Publisher wallet.** Create a new, dedicated mainnet wallet for publishing (the developer creates it, never an
       agent; keep the keypair file out of the repo). Fund it: the portal quotes the exact amount (minting the App NFT + metadata storage, reportedly ~0.2 SOL), and the CLI refuses to publish a release below 0.016 SOL
       (Release NFT rent ≈ 0.015 SOL + fees). Every later update mints another Release NFT.
3. [ ] **Publisher Portal account** at <https://publish.solanamobile.com>: sign up with email, create the publisher
       profile (fill the `<<…>>` fields in `store-listing.yaml`), complete **KYC/KYB**, connect the publisher wallet.
4. [ ] **Create the dApp** with the data from `store-listing.yaml` and the files in `media/`, then **Save and sign**:
       this mints the **App NFT** (costs SOL). Check that the listing shows both an App NFT and a wallet authority.
5. [ ] **Submit the release** (mints the **Release NFT**, costs SOL), either in the portal (Releases → New Version →
       upload `tailsweep-v1.0.2-release.apk`) or with the CLI (Node ≥ 22):

       ```bash
       npm i -g @solana-mobile/dapp-store-cli@latest
       export DAPP_STORE_API_KEY=…   # Portal → Settings → API keys (better: --api-key-stdin)
       dapp-store --apk-file tailsweep-v1.0.2-release.apk \
         --keypair /path/to/publisher.json \
         --whats-new "Signed with the dedicated TailSweep release key." \
         --idempotency-key tailsweep-1.0.2 --verbose
       ```

6. [ ] **Review** by Solana Mobile (typically 3–4 business days for a new app); answer from the support email.

There is no offline dry-run in the current CLI; the only free pre-checks are the local ones above
(`apksigner verify --print-certs`, `aapt dump badging`, image sizes).

## Building a signed release APK

```bash
# Keystore path + alias; passwords come from a secret store, never from the command line or a file in the repo.
export TAILSWEEP_UPLOAD_STORE_FILE=/secure/path/tailsweep-release.p12
export TAILSWEEP_UPLOAD_KEY_ALIAS=tailsweep
export TAILSWEEP_UPLOAD_STORE_PASSWORD="$(security find-generic-password -a tailsweep-release -s tailsweep-android-keystore -w)"
export TAILSWEEP_REQUIRE_RELEASE_SIGNING=true   # fail instead of silently falling back to the debug key
npx expo prebuild -p android
(cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a,x86_64)
"$ANDROID_HOME"/build-tools/<version>/apksigner verify --print-certs android/app/build/outputs/apk/release/app-release.apk
# expect CN=TailSweep and the SHA-256 above, never CN=Android Debug
```

`TAILSWEEP_UPLOAD_KEY_PASSWORD` defaults to the store password. Without `TAILSWEEP_UPLOAD_STORE_FILE` the release build
falls back to the debug key (with a warning), so anyone can still build the project; such an APK is not valid for the
dApp Store.

For each update: bump `expo.version` and `expo.android.versionCode` in `app.json`, sign with the same key, compare the
certificate SHA-256 with the one above.
