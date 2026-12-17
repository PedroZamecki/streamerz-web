# Streamerz Web release roadmap

## What is ready today

- [x] Compare landscape and portrait OBS scenes with matching HUD crop highlights for the minimap, champion, health bar and hotbar.

- [x] Dark-first liquid-glass website built to Chrome Modern Web Guidance (`@layer`, `light-dark()`, `<meta name="color-scheme">`, native `<dialog>`, `[popover]`, `::details-content`, `@view-transition`, container queries, zero legacy findings).
- [x] Full desktop showcase (`actions`, `overlays`, `servers`, `settings` screenshots with modal zoom), auto-latest Windows/Linux downloads, install/overlay/automation guides, and Markdown automation export.
- [x] Multi-template Overlay Studio (`Clock`, `Goal bar`, `Now playing`, `Starting soon`) with live OBS scene backdrops, manifest inspector, and client-side `.streamerz` ZIP export (works with zero account).
- [x] Overlay Studio 1.16: seven designs (adds `Alert card`, `Multi-chat box`, `Camera / vertical frame`), five
  color roles with curated palettes, local image sampling and WCAG contrast checks, a 16:9 or 9:16 preview
  stage with a local simulator, an MCP prompt and companion suggestions. The preview and the exported page
  share one renderer (`src/lib/overlay-runtime.js`).
- [ ] Cloud save and publish for the three new designs (Worker kinds, SQL constraints and tests); until then
  they export locally.
- [x] Marketplace cataloging all 24 official desktop overlays alongside PostgreSQL-backed creator packs, free claims, private creator grants by `@handle`, paid listing config masking, and transparent 90/10 revenue split display.
- [x] Consolidated PostgreSQL schema (`20261127000001_backup_interest.sql`, `20261128000002_platform_mvp.sql`) with Row Level Security, per-account limits, a server-only `oauth_credentials` table, 100 KB backup snapshots, profile handles, and revocable device records.
- [x] Production hardening: API security headers (`X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Cache-Control: no-store`), zero mock auth/OAuth code in production Worker or UI, configurable `PILOT_OPEN_SIGNUPS` toggle, Open Graph & Twitter preview card, `sitemap.xml`, `robots.txt`, `SoftwareApplication` JSON-LD, `/privacy/` & `/terms/` pages, MIT `LICENSE`, and GitHub Actions CI + Cloudflare Workers deploy workflows.
- [x] Official Supabase CLI local stack (`supabase/config.toml`, `supabase/seed.sql`, real PostgreSQL 17 pgTAP tests in `supabase/tests/rls_and_rpc.sql`), real GoTrue + Mailpit OTP integration and Playwright E2E suites, and live hosted audit script (`npm run supabase:check`).

## Stage 1: Public static-first launch (live)

- [x] Published `PedroZamecki/streamerz-web` as a public GitHub repository (keeping `PedroZamecki/streamerz` GitHub Pages dedicated to signed Linux `apt`/`rpm`/`arch`/`flatpak` package repos).
- [x] Deployed live on Cloudflare Workers at `https://streamerz.streamerz-web.workers.dev/` with `PILOT_ENABLED=false` (zero credentials, zero cost).
- [x] The hosted `/api/pilot` reports accounts enabled and open signups disabled as of 2026-12-04.
- [x] Set both GitHub repository homepages to `https://streamerz.app/`.
- [ ] Optional: add `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` in GitHub secrets (or finish connecting Cloudflare Workers Builds on the `streamerz` Worker with `npm run build` + `npx wrangler deploy`) for auto-deploy on push to `main`.

## Stage 2: Custom domain and hosted Supabase accounts

- [x] Attach `streamerz.app` to Cloudflare Workers with HTTPS.
- [ ] Create staging and production Supabase projects, link via `npx supabase link`, and push migrations via `npm run db:push` (keeping `private` outside exposed Data API schemas).
- [ ] Configure transactional SMTP for email OTP codes, set `PILOT_OPEN_SIGNUPS` (`false` for invite-only beta or `true` for open sign-ups), and configure Google identity OAuth callbacks (`/account/` and `/pilot/`).
- [ ] Audit the live hosted project with `npm run supabase:check`, then set Cloudflare Worker vars (`PILOT_ENABLED=true`, `PILOT_OPEN_SIGNUPS`, `PILOT_CONTACT`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`) and add Cloudflare Rate Limiting rules on `/api/*`.
- [ ] Add self-serve account deletion endpoint/flow (using Supabase Admin delete via server secret) to complement email-based deletion requests.

## Stage 3: Production OAuth apps with the least server use

- [x] Implement the stateless Kick OAuth token helper in the Worker (`POST /api/v1/kick/token` and `POST /api/v1/kick/refresh`, gated by `KICK_ENABLED`, no token vault or logs).
- [ ] Register the production Streamerz Kick app, set `KICK_CLIENT_ID` and `KICK_CLIENT_SECRET`, and validate the live Kick pilot against the provider decisions and release gates in the [1.11.0 integration plan](#streamerz-1110-desktop-integration).
- [ ] Prepare the YouTube consent screen, verified domain, scope demo and quota budget. Submit verification and any quota extension required by the chosen features.
- [ ] Validate the direct Twitch client registration and broadcaster/bot scope split. Evaluate Spotify production access and TikTok LIVE authorization separately.

## Stage 4: Desktop app integration (`streamerz` Rust repo)

- [ ] Implement and test the [1.11.0 integration plan](#streamerz-1110-desktop-integration) with the desktop version PR.
- [x] Resolve the latest stable desktop release at runtime, independent of website deployments.

## Stage 5: Paid Marketplace checkout and creator payouts

- [ ] Verify business entity, tax/invoicing obligations (including Brazilian accounting quote), seller terms, and refund/dispute rules.
- [ ] Integrate hosted checkout and creator payouts after choosing a payment provider. Grant paid entitlements from verified payment events and reconcile refunds and chargebacks.
- [ ] Add automated `.streamerz` upload checks and manual creator review for paid packs. Test the delivery model with a private creator grant before enabling checkout.

## Streamerz 1.11.0 desktop integration

### Principles (owner decisions, 2026-12-04)

- **Least Streamerz API use.** Desktop features talk to providers directly whenever the provider allows it. The API only does what cannot be done without a server secret or an ownership check, and keeps as little state as possible.
- **Always a fallback.** Every API-backed feature is opt-in and has a local path: user-configured provider apps, local and folder backups, local `.streamerz` import. Streamerz works fully signed out and with the API down.
- **No Windows code signing yet.** SignPath has not approved the project. Releases protect updates with Streamerz's own Ed25519 release signature instead. Real Windows hardware tests come later; Wine smoke tests stay in place until then.

### Release scope and user experience

- **Implemented locally.** Browser approval, device sessions with rotation and revocation, a typed desktop snapshot for theme, language and animations, and signed grant-only packs. Real GoTrue, Mailpit and PostgREST tests cover the service. A native Linux desktop run covers browser approval, backup on one install, restore on another, a signed pack rendering in real OBS, and per-device sign-out. Hosted pack enablement still needs a private bucket, a production verification key and a reviewed release. Use the [pilot operator guide](PACKS.md).
- **1.11.0 target.** An opt-in account card with **Sign in**, **Back up now**, **Restore**, and **My packs**. The system browser handles email OTP and explicit device approval. Show the signed-in account, last backup and any action required. The Account Hub lists and revokes devices. Reuse desktop Accounts, Backups and Overlays in GPUI and expose the same operations through the toolkit-independent core and MCP.
- **Invite pilot.** Complete one journey from fresh desktop install through browser approval, backup round trip, private creator-granted pack install and real OBS rendering. Keep live checkout and new managed providers behind independent flags. Kick is the first candidate for a managed provider pilot once its minimum feature set passes a live account test.
- **Separate repos.** Keep Streamerz Web as the API and storefront, and Streamerz as the desktop and release repo. Keep one desktop version branch and PR under the desktop release rules. Share a versioned JSON contract and golden fixtures covering device auth, backup and pack verification. Deploy backward-compatible web changes with flags off before testing the packaged desktop candidate. The public site and official overlays continue to work with accounts disabled.

### What already exists

- **Web.** [The Worker](service/worker.mjs) uses Supabase Auth for web API requests. `POST /api/devices/pair` creates a device record and display fingerprint. It issues no desktop credential. Provider connections have metadata and a private vault table, but connection writes return `501`. The catalog masks paid config, and the grant schema supports free claims and creator grants. There is no paid order ledger or protected artifact endpoint.
- **Desktop.** Existing Rust code opens the system browser with a loopback OAuth listener, protects local credentials through Windows DPAPI and Linux Secret Service, makes local rollback backups, and imports format-1 `.streamerz` archives. The local backup contains settings and community files. It is unsuitable as the cloud format. Twitch already uses a public client ID. Kick and YouTube take user-configured credentials, and Spotify supports user-provided PKCE credentials and local media sessions. The SignPath steps were skipped in the [v1.10.2 release build](https://github.com/PedroZamecki/streamerz/actions/runs/47410612943).
- **Before enabling desktop access.** Audit the exposed Supabase RPCs and grants directly. The current snapshot RPC accepts supplied size, hash and summary, while secret scanning is in the Worker. Snapshot and device limits use count-then-insert. Move enforceable validation and atomic limits to the database or a transaction that browser roles cannot bypass. Review all catalog, entitlement, design and storage paths for protected-content disclosure and prevent direct writes to managed connection state.

### Sign-in and session contract

1. The app opens a temporary listener on `127.0.0.1` with an OS-assigned port. It generates state and an S256 PKCE verifier in memory, and sends the challenge and callback address to `POST /api/v1/desktop/pair/start`. The Worker accepts only the literal loopback host, valid port and fixed callback path. It stores a short-lived transaction and returns a first-party browser URL containing an opaque request reference.
2. The existing Account Hub authenticates the user, verifies the web session at approval, and shows the account, device name and a short matching phrase in both surfaces before approval. The phrase helps identify the request and carries no authority. Approval is an explicit authenticated POST with origin/CSRF protection, and the callback can only use the loopback URI bound at creation. The browser returns a single-use code and state. The app checks method, callback path, host and state before accepting either success or denial. Close the listener on completion, cancellation or timeout.
3. The native app exchanges code and verifier over HTTPS at `POST /api/v1/desktop/token`. Consume the code and create the session in one transaction. Return a short-lived opaque access token and a rotating refresh token. Start with a five-minute pairing window, ten-minute access lifetime and a 30-day idle refresh limit with an absolute expiry. Tune during the invite pilot. Store digests server-side, keep the access token in memory, and persist refresh material only through the OS credential store. If secure storage is unavailable, use a memory-only session with a clear message. The existing desktop plaintext fallback is unsuitable for cloud credentials.
4. Give desktop sessions explicit scopes for account status, backups and granted downloads. Derive account and device from the validated session on every request. Use a dedicated least-privilege server database role or narrowly privileged internal RPCs that browser roles cannot execute. Keep the existing browser auth path and account ownership policies. The desktop receives no Supabase user or service-role token, and cloud credentials stay out of overlays, configs, plugins, MCP responses and logs.
5. Check device revocation on every protected request and rotate the refresh family atomically. Serialize refresh on desktop. Handle a lost refresh response with a safe re-pair path if rotation already committed. Detect replay and revoke the affected family. The browser can revoke one device, and local sign-out clears credentials even during an outage. Account deletion revokes all devices and runs provider disconnect and data-deletion workflows.

PKCE protects the authorization code. For stronger protection against a copied access or refresh token, bind sensitive managed-provider and paid-artifact access to a per-install key with standard DPoP where supported by the chosen libraries. Validate the target method/URI, timestamps, token binding and replay IDs. Use OS-backed non-exportable keys where the platform supports them. A signed installer verifies the publisher and the distributed bytes. A per-install key proves possession of that key. The API should assume that a motivated user can reproduce the client protocol. [Native apps BCP](https://www.rfc-editor.org/rfc/rfc8252.html), [OAuth security BCP](https://www.rfc-editor.org/rfc/rfc9700.html), [DPoP](https://www.rfc-editor.org/rfc/rfc9449.html).

### Cloud backups

- Ship manual snapshot sync first. Format 1 contains only theme, language and animations. Before adding more portable settings or user-authored data, define a new typed version. Keep operational logs, community/chat history, machine paths and environment values, provider logins, local API/webhook credentials, arbitrary executable commands and protected pack bytes outside the format. Treat managed pack IDs and safe customization as references when supported, with rights rechecked when the pack is retrieved.
- Keep the 100,000-byte and five-snapshot limits. Validate actual UTF-8 size, schema and allowed fields at the trust boundary, derive digest and summary server-side, and apply the owner cap transactionally. Preserve exact validated UTF-8 payload bytes for round-trip checksum verification across Rust and JavaScript. Keep legacy JSONB snapshots readable with their original schema and explicit compatibility handling. A stable per-account idempotency key makes a retry return the same snapshot and detects conflicting content.
- Offer **Back up to a folder** with the same typed format as the no-server path: the user picks a synced folder (Dropbox, Google Drive, OneDrive, Syncthing) and Streamerz writes and reads snapshots there. Cloud snapshots stay optional.
- Restore only on explicit confirmation. Show a summary or diff, validate checksum and schema before applying, create a local safety backup and reuse the existing atomic restore/rollback flow. Preserve local provider credentials and machine bindings. Restore on clean and configured installs. In a racing upload retain both snapshots within quota, and never silently overwrite another device's work. Cloud outage or expired auth leaves local streaming and backups available.

### Protected marketplace packs

0. **Free and official packs need no API.** Publish them as signed static files (`signed-manifest.json` plus `pack.streamerz`) under the site's static assets, served without a Worker invocation. The desktop verifies the same pinned signature. Only private and paid packs use the authenticated path below.
1. **Authorize delivery.** Keep immutable versioned artifacts in private object storage. Catalog, previews and entitlement lists expose metadata only for protected packs. The Worker resolves the requested SKU/version and confirms an active entitlement and device session before streaming bytes with private, no-store delivery. A short-lived presigned URL can be considered for larger files if bearer-link sharing is acceptable. Use a test creator grant for 1.11.0, with a reviewed format-1 pack from the existing desktop importer. [R2 presigned URL behavior](https://developers.cloudflare.com/r2/api/s3/presigned-urls/).
2. **Verify publisher and contents.** Streamerz signs a manifest binding listing, version, hash, byte size, minimum client version and required capabilities. Desktop pins verification keys with key IDs and rotation support, verifies the manifest and bytes, then presents permissions before installing. Treat creator HTML, JS, archive paths and action content as untrusted. Set compressed and expanded limits, reject duplicate paths, and prevent privileged action execution by default. Start the private pilot with reviewed assets and declarative overlays. Before third-party code ships, isolate its browser origin and block network and local privileged APIs by default, with explicit grants and OBS compatibility tests. A valid signature alone does not establish that code is safe.
3. **Handle purchasing and revocation.** Use hosted checkout, a server-side price/creator mapping, a verified signed webhook and an idempotent order ledger. Confirm event identity, amount, currency and settled status with the payment provider. Record changes and handle out-of-order duplicates, refunds and chargebacks before checkout opens. Model paid rights independently of creator grants so a listing edit, withdrawal or direct grant cannot mint or silently erase a sale. Revocation blocks new downloads and updates. Preserve installed packs for local rendering during outages. Confirm buyers' refund, reinstallation, version and device-transfer rights before accepting money.
4. **Use encryption where it helps.** TLS and private encryption at rest protect normal delivery. If later needed to deter copying unopened archives between devices, test per-artifact AES-GCM with keys wrapped to a separate per-device public key using standard HPKE. Keep the signed manifest and server entitlement check. Defer device-bound offline leases until OBS behavior, recovery and the offline grace period have been agreed. Streamerz must eventually render usable content on a machine the buyer controls. An extracted copy or recording can still be redistributed. Updates, supported reinstall, optional opaque purchase watermarking and creator review provide protection and value beyond keeping the download private. [HPKE](https://www.rfc-editor.org/rfc/rfc9180.html).

### Provider routing and credentials

The existing Worker is the Streamerz API. All first-party account, backup and entitlement operations and calls using Streamerz-owned confidential credentials go through it. Direct native OAuth and event connections can remain where the provider supports public clients and abuse of shared project quota is acceptable. Expose named operations with fixed upstream hosts/methods and validated inputs. Avoid a generic HTTP proxy or a token vending endpoint. A public OAuth client ID is an identifier. Shared API keys, provider client secrets, refresh tokens and signing private keys have different access and storage requirements. Sending an encrypted app secret to a program that must decrypt it still gives that program the secret.

| Provider | Current desktop path | 1.11.0 direction and gate |
| --- | --- | --- |
| Kick | User-configured app, public chat read via Pusher, broadcaster and bot roles | Stateless Worker token helper (`POST /api/v1/kick/token` and `POST /api/v1/kick/refresh`, gated by `KICK_ENABLED=false`) is implemented and unit tested: it completes the PKCE code exchange and token refresh by adding the secret and returning only validated Kick token fields, storing no token, keeping no database row, logging no token, rejecting browser `Origin` headers, and rate-limiting per IP via `KICK_EDGE_LIMIT`. Register a Streamerz Kick app and set `KICK_CLIENT_ID` and `KICK_CLIENT_SECRET` before enabling. The desktop keeps tokens in the OS credential store and calls Kick directly for chat, sending and moderation, using its existing fixed loopback callback (`http://127.0.0.1:45563/callback`, which the Kick app registers exactly). Keep the user-configured app as the no-server fallback. Live webhooks stay out of scope. [Kick OAuth](https://github.com/KickEngineering/KickDevDocs/blob/main/getting-started/generating-tokens-oauth2-flow.md). |
| Twitch | Bundled public client ID, direct device login and EventSub WebSockets | Keep direct public-client Twitch for the first release slice. Verify token validation on startup and hourly, scope/identity separation for bot and broadcaster, and renew/revoke handling. Evaluate native S256 PKCE with the registered redirect as an optional smoother login. Broker confidential app operations if needed. If exclusive control over shared Twitch quota is required, migrate those operations to a confidential, server-held credential with authenticated endpoints and evaluate EventSub transport separately. A shipped public client ID carries no exclusivity. [Twitch OAuth](https://dev.twitch.tv/docs/authentication/getting-tokens-oauth/), [token validation](https://dev.twitch.tv/docs/authentication/validate-tokens/), [EventSub transports](https://dev.twitch.tv/docs/chat/authenticating/). |
| YouTube | User-configured Google desktop OAuth, separate YouTube consent | Keep the user-configured path. For a managed app use a server-side confidential client for Streamerz's shared quota, with fixed operations, separate Google sign-in and YouTube scopes, and daily per-account and project budgets. Verify selected scopes and partner approval requirements, prefer the supported live chat stream where viable, and honor provider polling cadence on fallback. Complete consent verification and any quota audit needed before public enablement. [Google desktop OAuth](https://developers.google.com/identity/protocols/oauth2/native-app), [scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification), [live chat](https://developers.google.com/youtube/data/live/streaming-live-chat), [quota audit](https://developers.google.com/youtube/data/guides/quota_and_compliance_audits). |
| Spotify | User-configured PKCE plus OS media-session Now Playing | Keep OS media metadata as the default for Now Playing. A shared Spotify app stays in a limited pilot until Extended Quota access and the intended overlay/playback use are approved. New Development Mode apps have a five-user allowlist and require the owner to keep Premium. Scope approved metadata and control independently, and keep Spotify audio outside Streamerz's relay. [Spotify authorization](https://developer.spotify.com/documentation/web-api/concepts/authorization), [quota modes](https://developer.spotify.com/documentation/web-api/concepts/quota-modes), [developer policy](https://developer.spotify.com/policy). |
| TikTok | Native anonymous reader plus the paired browser extension for signed-in actions | No API path. A server would have to hold users' TikTok sessions or reproduce TikTok's request signatures, which breaks often and risks bans. Study an extension-free mode where Streamerz drives a hidden tab in its dedicated Chromium profile through the browser's DevTools protocol (non-default profiles only since Chrome 136). Keep the extension as the fallback and for Firefox. Login Kit and Display API do not cover LIVE. [TikTok Login Kit](https://developers.tiktok.com/docs/en/login-kit-overview). |

Google account sign-in is first-party identity through Supabase and uses its own OAuth configuration if enabled. It grants no YouTube access. OBS, Streamlabs Desktop and Stream Deck are local integrations. StreamElements, Streamlabs donations and DonorDrive have separate credential models and stay outside the initial managed launch. Discord and IFTTT webhook URLs are credentials and belong outside portable backups.

### Production safeguards

- **Vault.** Use standard authenticated encryption (AES-GCM via a vetted library) with versioned key material outside the database, unique nonces and associated data binding environment, account, provider and role. Scope decryption to the OAuth broker, separate staging and production, and isolate vault, artifact signing and release signing keys. Single-flight refresh per account/provider/role, commit rotated tokens against a version/fence, and never let a late refresh restore a disconnected grant. If a provider rotates a token before storage commits and the result cannot be recovered, mark reconnect required. Revoke upstream on disconnect where supported and suppress late events.
- **Abuse and outage controls.** Limit anonymous start and callback traffic by IP and request, then apply per-account and per-device budgets, per-provider/operation quotas, concurrency caps and a global kill switch. Put cheap and strict request validation before provider calls. Protect state mutation with transactional locks or equivalent atomic limits. Return `429` with backoff and honor provider retry guidance. Use bounded event queues, reconnect on demand, and avoid new background work for disabled features. Record only redacted request IDs, outcomes, latency and quota consumption. Track refresh errors, webhook lag, storage denials and egress; rehearse rotation and feature shutdown.
- **Release trust.** Sign every release's checksums with the Streamerz release key and make the updater refuse anything else, with an offline backup key pinned for rotation. Enable the existing SignPath integration when approved. Require verified timestamped Authenticode and an expected publisher for the trusted Windows release and updater path. Keep signed Linux repositories, and use signed release metadata or detached signatures for standalone Linux binaries/AppImages before trusting them in the updater. Revalidate immediately before apply or elevation. Preserve build-once artifact reuse, sign only trusted matching version/tree artifacts, and verify the exact bytes to be published. Check production signing status on release artifacts. The presence of a conditional CI signing step alone is insufficient. [Microsoft SignTool](https://learn.microsoft.com/en-us/windows/win32/seccrypto/using-signtool-to-sign-a-file), [SignPath trusted builds](https://docs.signpath.io/trusted-build-systems/github).
- **Privacy and operations.** On a stable HTTPS origin, confirm production and isolated staging login, email delivery, OAuth callback registrations and data deletion. Explain what gets uploaded, who can read it, how disconnect and deletion work, and what checkout data is retained when commerce goes live. Log neither tokens nor private pack data. Feature flags must allow independent rollback of cloud login, backup writes, managed provider operations and paid checkout/delivery without breaking public pages or local workflows.

### Acceptance and sequence

| Work | Required evidence |
| --- | --- |
| 1. Contract and database | PGlite and PostgreSQL 17 pgTAP prove ownership, direct RPC denial, concurrency caps, safe retries, revoked sessions and unavailable protected bytes. Worker tests cover validation, fixed upstream and scopes. Real Worker/PostgREST/GoTrue/Mailpit tests exercise two accounts and actual OTP. |
| 2. Desktop login and backups | Packaged Windows and Linux builds open a real browser, approve an account, restart and refresh, then round-trip a snapshot to a second install. Check denial/cancel, callback mismatch, expired and duplicate exchange, simultaneous refresh, lost response, locked/missing keyring, wrong account, oversized/secret-containing/legacy snapshots and local rollback. Confirm online revocation and offline local use. |
| 3. Granted pack and OBS | Account A grants B a private pack, C is denied, B installs and it renders in real OBS. Validate with expired/revoked devices, bad signature/hash, dangerous archive entries, permission expansion, reinstall, and a network outage while an installed pack is running. Keep normal free format-1 import and export compatible. |
| 4. Managed provider and payment | In separate staging, use an actual authorized account for connect, one supported operation, refresh, disconnect and provider failure. Exercise webhook duplicate, wrong channel, invalid signature and rate limit cases. Before charging, test purchase, duplicate delivery, refund and chargeback using the payment provider's test environment. |
| 5. Release | Run `npm run check` including the real Supabase suites and Account Hub Playwright coverage at 375px and 1280px. Run the desktop local check, MCP and UI smoke, packaged Win/Linux tests, signing/updater tamper checks and hidden-window RSS/idle CPU comparison. Record real platform results in desktop `docs/TESTING.md`. Publish only the flags whose end-to-end checks passed and verify disable/rollback in staging. |

Owner decisions before expanding beyond the first slice: the exact initial backup fields, the Kick pilot account and allowed operations, the stable production domain and signing approval, and eventual paid-pack refund/reinstallation terms. Start with email OTP, manual snapshots, a reviewed grant-only pack and the existing local/provider workflows.

## Streamerz 1.15.0 online setup backups

Server side of the desktop's end-to-end sealed setup backups, built to the contract in the desktop
repository's `PLAN.md` ("Online setup backup contract (v1, both repositories)").

- [x] Routes under `/api/v1/desktop/setup/` with the desktop access token (`service/desktop-setup.mjs`):
  `GET quota`, `POST parts/check`, `PUT|GET parts/<hash>`, `GET|POST snapshots`,
  `GET|DELETE snapshots/<id>`. Off unless `SETUP_BACKUP_ENABLED=true` and the `SETUP_BACKUPS` R2
  binding exist: then `404 setup_backup_disabled` before any sign-in, and `GET /api/v1/capabilities`
  says `setupBackup: false`. The site and official overlays never depend on it.
- [x] Sealed parts in R2 at `u/<account id>/<hash>`, 28 bytes to 32 MiB, streamed to R2 with a fixed
  length (`FixedLengthStream`) and R2's own SHA-256 check, so a body that doesn't match its hash is
  refused (`400 hash_mismatch`) and nothing is stored. A part is stored once per account. Downloads
  stream to their owner only, with the usual API security headers.
- [x] Rows in `private` with RLS (`20261213000006_setup_backups.sql`): `setup_accounts` (salt, made on
  the first request), `setup_plans` (plan, limit bytes, max snapshots, media, until; written only by the
  service role), `setup_parts` (writing, ready, deleting) and `setup_snapshots` (label, made, size,
  kinds, sealed manifest up to 1,000,000 base64 characters, part list). Owners can read their own rows;
  all writes go through `public.desktop_setup`, which only the service role can call.
- [x] Plans: free 5 MB, one snapshot, no `media` or `sounds` (`403 media_not_in_plan`); `plus100`
  100 MB and 5 snapshots; `plus300` 300 MB and 10 snapshots (decimal bytes). Quota is the account's
  stored parts plus manifests (`413 quota_exceeded`). Over the count the oldest snapshot goes first, and
  an upload may use the room that will free, so a free account can always replace its one snapshot.
  A save that still doesn't fit is refused and changes nothing. Other errors: `409 missing_part`,
  `409 busy` (the same part is being written or deleted), `429 rate_limited`.
- [x] Deleting or replacing a snapshot retires the parts no snapshot uses and deletes them from R2.
  Uploads abandoned for a day, and R2 deletions that failed, are retried on the next quota check, save or deletion.
- [x] Rate limits: the shared per-address `DESKTOP_EDGE_LIMIT` (90 a minute) plus
  `SETUP_BACKUP_EDGE_LIMIT` per account (120 a minute).
- [x] Tests: PGlite SQL (`tests/database.test.mjs`), pgTAP (`supabase/tests/rls_and_rpc.sql`), Worker
  validation (`tests/worker.test.mjs`) and the real GoTrue + PostgREST + Wrangler local R2 journey
  (`tests/supabase.integration.test.mjs`). `npm run dev` gets a local R2 bucket when
  `SETUP_BACKUP_ENABLED=true` is in `.dev.vars` (with `DESKTOP_ENABLED=true`).
- [ ] Checkout (Stage 5) writes `setup_plans`; until then plans are granted by hand.

### Turning it on (owner)

Version 1.15.0 ships without an R2 binding. Local desktop setup backups remain available.
The Worker reports `setupBackup: false` even if the feature flag was previously enabled.

1. When online storage is approved, enable R2 and create a private bucket with
   `npx wrangler r2 bucket create streamerz-setup-backups`. Keep public access off.
   Add this top-level setting to `wrangler.jsonc` and deploy the Worker:

   ```json
   "r2_buckets": [{ "binding": "SETUP_BACKUPS", "bucket_name": "streamerz-setup-backups" }]
   ```
2. Push the migration to the hosted project: `npm run db:push` (or `supabase db push`).
3. Set `SETUP_BACKUP_ENABLED=true` on the Worker (with `DESKTOP_ENABLED` and the secret key already
   set). Set it back to `false` to turn the feature off at once; stored data is kept.
4. Grant a paid plan by hand, in the Supabase SQL editor:
   `select public.grant_setup_plan('<user id>', 'plus100', now() + interval '1 year');`
   (`plus300` for 300 MB; `null` for no end date). An expired plan falls back to free: nothing is
   deleted, but new uploads must fit the free limits and the next snapshot trims to one.
5. When an account is deleted, its rows go with it; also delete its R2 prefix `u/<user id>/`.

### Cost

R2 Standard storage is about US$0.015 per GB-month after the free 10 GB-month, with free egress (restores
cost nothing to download). Writes are Class A operations (about US$4.50 per million after 1 million free a
month) and reads Class B (about US$0.36 per million after 10 million free). A full 300 MB plan stores about
US$0.0045 a month, a full 100 MB plan about US$0.0015; a thousand full 300 MB accounts are about
US$4.35 a month. Card fees, not storage, decide the price floor (see the desktop plan's billing note).

## Streamerz 1.15.0 Kick follows relay

Kick's chat feed carries no follows; its signed `channel.followed` webhook needs a public address, so the
Worker receives it and relays it to the paired desktop (`service/kick-follows.mjs`). Owner decision
(2026-12-13): it runs on the owner's Cloudflare account only for accounts turned on by hand (later the paid
plans from US$0.50). The desktop's other way, the kick.com session, is local and needs none of this.

- [x] `POST /api/v1/kick/events` takes Kick's webhook, checks its RSA SHA-256 signature with Kick's public
  key, its timestamp (5 minutes) and fields, and hands it to one Durable Object per broadcaster
  (`KickFollows`), which subscribes the app to `channel.followed` while a desktop listens.
- [x] Signed forwarding: each WebSocket message is the JSON text
  `{"id": <Kick-Event-Message-Id>, "time": <Kick-Event-Message-Timestamp>, "signature": <Kick-Event-Signature>,
  "body": <the raw request body exactly as Kick sent it>}`. The desktop checks Kick's RSA PKCS#1 v1.5
  SHA-256 signature over `id + "." + time + "." + body` with the key from
  `GET https://api.kick.com/public/v1/public-key`, so the relay can't invent or change a follow.
- [x] Missed follows are kept 24 hours, at most 5,000 per broadcaster (oldest out first), and replayed
  after `?after=<message id>` (an unknown id replays everything kept). Without a listening desktop the Kick
  subscription is removed at the next alarm (5 to 10 minutes); what was kept stays until it expires.
- [x] Manual access: `private.account_features (user_id, feature, granted_at, note)` with RLS (owners read
  their own rows, only the service role writes). `GET /api/v1/desktop/account` returns `features: [...]`.
- [x] `GET /api/v1/desktop/kick/follows/<broadcaster id>` (WebSocket, desktop access token): `403
  kick_follows_not_enabled` without the `kick_follows` feature; the desktop also sends its Kick user token
  as `Kick-Authorization: Bearer <token>`, the Worker asks Kick `GET /public/v1/users` whose token it is and
  requires that id to be the broadcaster (`403 kick_channel_not_yours`, `401 kick_sign_in_required` when
  Kick refuses the token or it is missing, `503 kick_unavailable` when Kick can't answer). The Kick token
  is never stored, logged or passed to the Durable Object. `404 kick_follows_disabled` when the relay is
  off, `429` past `KICK_EDGE_LIMIT`.
- [x] `GET /api/v1/capabilities` says `kickFollows: true` when the relay is on (the server can); the
  account's `features` say whether this user may.
- [x] Tests: PGlite SQL (`tests/database.test.mjs`), pgTAP (`supabase/tests/rls_and_rpc.sql`), Worker and
  Durable Object units (`tests/kick.test.mjs`) and the real Miniflare Durable Object with GoTrue and
  PostgREST, the feature granted and not (`tests/kick-follows.integration.mjs`).
- [x] A relay on its own server (`vps-relay/`) is advertised by setting `KICK_RELAY_VPS_URL` on the Worker to
  its HTTPS origin (no path): `GET /api/v1/capabilities` then says `kickRelayOrigin`. Unset or anything
  else advertises nothing.
- [ ] Paid plans grant `kick_follows` through checkout (Stage 5); until then by hand.

### Turning it on (owner)

1. Push the migration to the hosted project: `npm run db:push`.
2. In the Streamerz app on kick.com (Developer settings), turn on webhooks with the URL
   `https://streamerz.app/api/v1/kick/events`, and set `KICK_CLIENT_ID` and `KICK_CLIENT_SECRET` on the
   Worker (shared with the token helper).
3. Set `KICK_FOLLOWS_ENABLED=true` on the Worker (the `KICK_FOLLOWS` Durable Object is bound in
   `wrangler.jsonc`). `false` turns it off at once.
4. Grant an account from a terminal in this repository, with the hosted project's keys set only in that
   shell (never in a file in the repository):

   ```sh
   export SUPABASE_URL=https://<project ref>.supabase.co SUPABASE_SECRET_KEY=sb_secret_...
   npm run feature -- grant someone@example.com kick_follows "pilot, 2026-12"
   npm run feature -- list                      # every grant; or: list <email or id> [kick_follows]
   npm run feature -- revoke someone@example.com kick_follows
   ```

   Without those variables the script uses the local stack (`npm run db:start`). The desktop picks up a
   grant the next time it reads its account; a revoke takes effect on its next connection (within about 20
   minutes: the room asks every desktop to renew after 15).
