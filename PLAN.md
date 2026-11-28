# Streamerz Web release roadmap

## What is ready today

- [x] Dark-first liquid-glass website built to Chrome Modern Web Guidance (`@layer`, `light-dark()`, `<meta name="color-scheme">`, native `<dialog>`, `[popover]`, `::details-content`, `@view-transition`, container queries, zero legacy findings).
- [x] Full desktop showcase (`actions`, `overlays`, `servers`, `settings` screenshots with modal zoom), auto-latest Windows/Linux downloads, install/overlay/automation guides, and Markdown automation export.
- [x] Multi-template Overlay Studio (`Clock`, `Goal bar`, `Now playing`, `Starting soon`) with live OBS scene backdrops, manifest inspector, and client-side `.streamerz` ZIP export (works with zero account).
- [x] Marketplace cataloging all 24 official desktop overlays alongside PostgreSQL-backed creator packs, free claims, private creator grants by `@handle`, paid listing config masking, and transparent 90/10 revenue split display.
- [x] Consolidated PostgreSQL schema (`001_backup_interest.sql`, `002_platform_mvp.sql`) with Row Level Security, per-account row caps (5 backups, 50 designs, 25 listings, 20 active devices), server-only `oauth_credentials` vault, portable 100 KB backups with automatic secret-field blocking, profile handles, and revocable desktop device pairing.
- [x] Production hardening: API security headers (`X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Cache-Control: no-store`), simulated OAuth gated strictly to `localDev`, Open Graph & Twitter preview card, `sitemap.xml`, `robots.txt`, `SoftwareApplication` JSON-LD, `/privacy/` & `/terms/` pages, MIT `LICENSE`, and GitHub Actions CI + Cloudflare Workers deploy workflows.
- [x] Local zero-config PostgreSQL dev stack (`npm run dev` via PGlite) plus automated unit, PGlite RLS, fullstack HTTP-to-Postgres, Playwright (375px and 1280px, dark and light), and Wrangler dry-run checks.

## Stage 1: Public static-first launch (now)

- [ ] Push `PedroZamecki/streamerz-web` as a public GitHub repository (keeping `PedroZamecki/streamerz` GitHub Pages dedicated to signed Linux `apt`/`rpm`/`arch`/`flatpak` package repos).
- [ ] Run `npx wrangler login` and `npm run build && npx wrangler deploy` to go live on `*.workers.dev` with `PILOT_ENABLED=false` (zero credentials, zero cost).
- [ ] Add `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and `SITE_URL` in GitHub repository settings so pushes to `main` deploy automatically.
- [ ] Set `PedroZamecki/streamerz` GitHub repo homepage URL to the live site and add a link in the desktop README.

## Stage 2: Custom domain and hosted Supabase accounts

- [ ] Buy and attach a custom domain (for example `streamerz.app`) in Cloudflare DNS with HTTPS, MFA, and recovery codes, then update `SITE_URL` in GitHub Actions.
- [ ] Create staging and production Supabase projects and apply `001_backup_interest.sql` and `002_platform_mvp.sql` (keeping `private` outside exposed Data API schemas).
- [ ] Configure transactional SMTP for email OTP codes, decide invite-only vs. open sign-up (`shouldCreateUser` toggle), and configure Google identity OAuth callbacks (`/account/` and `/pilot/`).
- [ ] Configure Cloudflare Worker vars/secrets (`PILOT_ENABLED=true`, `PILOT_CONTACT`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`) and add Cloudflare Rate Limiting rules on `/api/*`.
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
