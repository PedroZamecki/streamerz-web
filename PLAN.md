# Streamerz Web release roadmap

## What is ready today

- [x] Dark-first liquid-glass website built to Chrome Modern Web Guidance (`@layer`, `light-dark()`, `<meta name="color-scheme">`, native `<dialog>`, `[popover]`, `::details-content`, `@view-transition`, container queries, zero legacy findings).
- [x] Full desktop showcase (`actions`, `overlays`, `servers`, `settings` screenshots with modal zoom), auto-latest Windows/Linux downloads, install/overlay/automation guides, and Markdown automation export.
- [x] Multi-template Overlay Studio (`Clock`, `Goal bar`, `Now playing`, `Starting soon`) with live OBS scene backdrops, manifest inspector, and client-side `.streamerz` ZIP export (works with zero account).
- [x] Marketplace cataloging all 24 official desktop overlays alongside PostgreSQL-backed creator packs, free claims, private creator grants by `@handle`, paid listing config masking, and transparent 90/10 revenue split display.
- [x] Consolidated PostgreSQL schema (`20261127000001_backup_interest.sql`, `20261128000002_platform_mvp.sql`) with Row Level Security, per-account row caps (5 backups, 50 designs, 25 listings, 20 active devices), server-only `oauth_credentials` vault, portable 100 KB backups with automatic secret-field blocking, profile handles, and revocable desktop device pairing.
- [x] Production hardening: API security headers (`X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Cache-Control: no-store`), zero mock auth/OAuth code in production Worker or UI, configurable `PILOT_OPEN_SIGNUPS` toggle, Open Graph & Twitter preview card, `sitemap.xml`, `robots.txt`, `SoftwareApplication` JSON-LD, `/privacy/` & `/terms/` pages, MIT `LICENSE`, and GitHub Actions CI + Cloudflare Workers deploy workflows.
- [x] Official Supabase CLI local stack (`supabase/config.toml`, `supabase/seed.sql`, real PostgreSQL 17 pgTAP tests in `supabase/tests/rls_and_rpc.sql`), real GoTrue + Mailpit OTP integration and Playwright E2E suites, and live hosted audit script (`npm run supabase:check`).

## Stage 1: Public static-first launch (live)

- [x] Published `PedroZamecki/streamerz-web` as a public GitHub repository (keeping `PedroZamecki/streamerz` GitHub Pages dedicated to signed Linux `apt`/`rpm`/`arch`/`flatpak` package repos).
- [x] Deployed live on Cloudflare Workers at `https://streamerz.streamerz-web.workers.dev/` with `PILOT_ENABLED=false` (zero credentials, zero cost).
- [x] Linked both GitHub repository homepages to `https://streamerz.streamerz-web.workers.dev/`.
- [ ] Optional: add `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` in GitHub secrets (or finish connecting Cloudflare Workers Builds on the `streamerz` Worker with `npm run build` + `npx wrangler deploy`) for auto-deploy on push to `main`.

## Stage 2: Custom domain and hosted Supabase accounts

- [ ] Buy and attach a custom domain (for example `streamerz.app`) in Cloudflare DNS with HTTPS, MFA, and recovery codes, then update `SITE_URL` in GitHub Actions.
- [ ] Create staging and production Supabase projects, link via `npx supabase link`, and push migrations via `npm run db:push` (keeping `private` outside exposed Data API schemas).
- [ ] Configure transactional SMTP for email OTP codes, set `PILOT_OPEN_SIGNUPS` (`false` for invite-only beta or `true` for open sign-ups), and configure Google identity OAuth callbacks (`/account/` and `/pilot/`).
- [ ] Audit the live hosted project with `npm run supabase:check`, then set Cloudflare Worker vars (`PILOT_ENABLED=true`, `PILOT_OPEN_SIGNUPS`, `PILOT_CONTACT`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`) and add Cloudflare Rate Limiting rules on `/api/*`.
- [ ] Add self-serve account deletion endpoint/flow (using Supabase Admin delete via server secret) to complement email-based deletion requests.

## Stage 3: Real production OAuth apps and encrypted token vault

- [ ] **Kick (first priority):** Register an owner-controlled Kick OAuth app, build server-side PKCE code exchange + encrypted token storage in `private.oauth_credentials` (AES-GCM key in Worker secret, never in Postgres), atomic refresh-token rotation, and token revocation on disconnect.
- [ ] **YouTube / Google:** Prepare verified domain, privacy/terms policy, feature-to-scope table, demo video, and submit Google sensitive scope verification plus YouTube Data API quota request.
- [ ] **Twitch:** Register production web redirect URLs while keeping broadcaster, bot, and website sign-in scopes separate.
- [ ] **TikTok & Spotify:** Submit TikTok Login Kit review; evaluate Spotify extended quota eligibility (local Now Playing stays login-free).

## Stage 4: Desktop app integration (`streamerz` Rust repo)

- [ ] Add short-lived PKCE desktop pairing handshake so Streamerz desktop opens `/account/` in the system browser, exchanges an approved pairing code for a scoped device token, and stores it in Windows DPAPI / Linux keyring.
- [ ] Add one-click desktop sync for portable backups (with pre-upload secret preview), managed OAuth connections, and downloading granted `.streamerz` overlays directly into Overlays.
- [ ] Wire `streamerz`'s release workflow to trigger `repository_dispatch` (`desktop-release`) on `streamerz-web` when new desktop versions ship.

## Stage 5: Paid Marketplace checkout and creator payouts

- [ ] Verify business entity, tax/invoicing obligations (including Brazilian accounting quote), seller terms, and refund/dispute rules.
- [ ] Integrate hosted checkout and creator payouts (Stripe Connect / Mercado Pago or Paddle depending on entity eligibility), add immutable order/webhook ledger tables, and grant `paid_license` entitlements strictly from verified webhooks.
- [ ] Add automated `.streamerz` upload scanning (zip-bomb limits, path traversal checks, permission manifest verification) and manual creator review for paid packs.
