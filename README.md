# Streamerz Web

Public website, interactive Overlay Studio, 32-overlay catalog, Creator Marketplace, and account backend for Streamerz.

- **Public site (zero backend needed):** Homepage, desktop downloads, install/overlay/automation guides, all 32 official desktop overlays, and full multi-template Overlay Studio `.streamerz` export work with `PILOT_ENABLED=false` and zero credentials.
- **Real local database (`npm run db:start`):** Boots the official Supabase CLI stack in Docker (PostgreSQL 17, GoTrue Auth, PostgREST, Kong, Supabase Studio on `:54323`, and Mailpit on `:54324`), runs timestamped SQL migrations in `supabase/migrations/` with real Row Level Security, and seeds test users in `supabase/seed.sql`.
- **Production architecture:** Static Astro output in `dist/` + Cloudflare Worker (`service/worker.mjs`) + hosted Supabase Auth and PostgreSQL (`private` schema outside PostgREST + `security invoker` RPCs). See [AGENTS.md](AGENTS.md) for engineering rules and [PLAN.md](PLAN.md) for the launch roadmap.

## Run locally

Requires Node 22.23.4 or newer (plus Docker for local Supabase):

```sh
npm ci
npm run db:start   # Real Postgres 17 + GoTrue + PostgREST + Mailpit + Studio
npm run dev        # Worker API (:18787) + Astro HMR (:4321) wired to local Supabase
```

When local Supabase is running:
- **App:** `http://127.0.0.1:4321`
- **Developer accounts:** `http://127.0.0.1:4321/dev/` lets you pick a seeded local account and sign in with a Mailpit code.
- **Mailpit inbox (real OTP codes):** `http://127.0.0.1:54324` (seeded emails: `alice@streamerz.local`, `bob@streamerz.local`, `studio@streamerz.local`)
- **Supabase Studio:** `http://127.0.0.1:54323`

Without Docker running, `npm run dev` still works cleanly in static-only mode (`PILOT_ENABLED=false`), or you can copy `.dev.vars.example` to `.dev.vars` to point at a hosted staging Supabase project. To run inside the full Cloudflare Wrangler local runtime against built `dist/`, run `npm run dev:edge`.

## Testing & verification

| Command | What it runs |
| --- | --- |
| `npm test` | Fast unit, Worker contract, `.streamerz` ZIP, copy/icon lint, and PGlite SQL RLS tests |
| `npm run test:db` | Real PostgreSQL 17 pgTAP suite (`supabase/tests/rls_and_rpc.sql`) |
| `npm run test:integration` | Real HTTP -> Worker -> GoTrue + Mailpit OTP -> PostgREST -> Postgres 17 integration suite |
| `npm run test:e2e:supabase` | Real Playwright browser E2E logging in via live Mailpit OTP emails |
| `npm run test:browser` | Playwright E2E against `wrangler dev --local` (375px and 1280px, dark/light, no-JS) |
| `npm run supabase:check` | Non-destructive security & PostgREST exposure audit for local or hosted Supabase |
| `npm run check` | Runs all fast checks, plus `test:db`, `supabase:check`, `test:integration`, and `test:e2e:supabase` when local Supabase is running |

## Hosted Supabase setup

1. Create or link the Supabase project and run `npm run db:push`. Keep **Exposed schemas** in the Data API limited to `public`.
2. In **Authentication → URL Configuration**, set **Site URL** to `https://streamerz.app`. Add these exact redirect URLs:
   - `https://streamerz.app/account/`
   - `https://streamerz.app/pilot/`

   Give a staging project its own URLs. Avoid wildcard redirects for Worker previews. If the previous Worker host still serves sign-in pages, keep its existing exact redirects during the migration.
3. To let anyone create an account, leave **Allow new users to sign up** on in Supabase and set `PILOT_OPEN_SIGNUPS=true` on the Worker. For invite-only access, turn sign-ups off in Supabase and leave `PILOT_OPEN_SIGNUPS=false`. Supabase enforces registration policy; the Worker flag only changes the sign-in form. Install the hosted email code templates from [supabase/templates](supabase/templates/) in **Authentication → Email Templates**. The local `supabase/config.toml` is for development, where `npm run dev` opens sign-ups unless `PILOT_OPEN_SIGNUPS` is set.
4. Run the non-destructive hosted [Supabase audit](dev/supabase-check.mjs) before enabling accounts:
   ```sh
   SUPABASE_URL=https://example.supabase.co \
   SUPABASE_PUBLISHABLE_KEY=sb_publishable_... \
   WORKER_URL=https://streamerz.app \
   npm run supabase:check
   ```
5. In the Worker settings, set `PILOT_ENABLED=true`, `PILOT_CONTACT=support@streamerz.app`, `SUPABASE_URL`, and `SUPABASE_PUBLISHABLE_KEY`. Deploy code through the protected `main` pull request workflow.

### Enable Google sign-in

1. In [Google Cloud](https://console.cloud.google.com/), create or pick a project. Open **Google Auth Platform → Branding**, fill in the app name (Streamerz), support email, logo, and links to `https://streamerz.app/privacy/` and `https://streamerz.app/terms/`, and add `streamerz.app` under **Authorized domains**.
2. In **Audience**, choose **External**. While it is in **Testing**, only the test users listed there can sign in; select **Publish app** to open it to everyone. Sign-in asks only for `openid`, `email` and `profile`, which need no Google verification.
3. In **Data Access**, add the `openid`, `.../auth/userinfo.email` and `.../auth/userinfo.profile` scopes.
4. In **Clients**, create an OAuth client of type **Web application**:
   - **Authorized JavaScript origins:** `https://streamerz.app`
   - **Authorized redirect URIs:** the callback shown in Supabase under **Authentication → Sign In / Providers → Google**, `https://<ref>.supabase.co/auth/v1/callback`

   Copy the client ID and secret.
5. In Supabase **Authentication → Sign In / Providers → Google**, turn it on and paste the client ID and secret. Leave **Skip nonce checks** off.
6. Set `PILOT_GOOGLE_ENABLED=true` in the Worker variables and deploy. Test Google sign-in, email sign-in and device approval on `https://streamerz.app/account/`. The button only appears on the canonical site and local origins.

To try it locally, add `http://127.0.0.1:54321/auth/v1/callback` to the same client's redirect URIs (or create a second client), then:

```sh
cat > supabase/.env <<'ENV'
SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID=<client id>
SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET=<client secret>
ENV
```

Set `enabled = true` under `[auth.external.google]` in `supabase/config.toml` without committing it, run `npm run db:stop && npm run db:start`, and restart `npm run dev`. It shows the Google button when the local provider is on. `supabase/.env` is ignored by Git. [Supabase Google sign-in](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)

Google profile pictures appear in the header and on the account page. Streamerz shows the Google-hosted image and falls back to the email's initial, with no image uploads or storage.

### Support and sign-in email

- **Incoming support.** In Cloudflare **Compute → Email Service → Email Routing**, verify the destination inbox and add a forwarding rule for `support@streamerz.app` if needed. Check the existing rule with `npx wrangler email routing rules list streamerz.app`. This forwards incoming mail to an existing inbox. If you also want to reply as `support@streamerz.app`, configure that sender with a mail provider or mailbox service. [Cloudflare Email Routing](https://developers.cloudflare.com/email-service/get-started/route-emails/)
- **Outgoing sign-in codes.** Pick a transactional SMTP provider and verify your sender domain in Cloudflare DNS. In Supabase **Authentication → Emails → SMTP Settings**, enable custom SMTP, enter the host, TLS port and credentials, and set the sender name to `Streamerz` and address to `signin@streamerz.app` or another address you control. Check delivery with a test invite and one-time code. Cloudflare Email Sending is also an SMTP option once you onboard the sender domain. It uses `smtp.mx.cloudflare.net:465` with implicit TLS and an Email Sending token. [Supabase custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp), [Cloudflare SMTP](https://developers.cloudflare.com/email-service/examples/email-sending/smtp/)

### Website domain and desktop release

`streamerz.app` is the canonical site. Keep the legacy Worker host serving API calls and pack files while desktop v1.11.0 is in use. Update the default cloud origin in the desktop repository before retiring the legacy host.

Installer links and version labels follow GitHub's latest stable release without a web redeploy. If GitHub is unavailable, the installer links remain available. Every page has one URL in every language. The Worker serves the visitor's language from the `streamerz-language` cookie (set by the header's language menu) or else the browser's `Accept-Language`; `npm run dev` does the same through `dev/language-plugin.mjs`. Translated pages are built under `/pt-br/`. That address answers by itself for search engines, and a person who opens it keeps Portuguese at the plain URLs. The theme follows the browser color scheme until the theme menu overrides it.

Guides come from the desktop repository's Markdown (`src/lib/guides.js` lists them). The build downloads the latest release's docs once (cached in `node_modules/.cache/streamerz-docs`; set `STREAMERZ_DOCS_DIR=../streamerz` to use a local checkout), publishes every listed doc and each trigger and sub-action reference page under `/guides/`, and uses `NAME.pt-BR.md` when the release has it (or a translation kept in `src/guides/`). In the browser, a guide fetches the same file from GitHub when a newer release is out.

### Streamerz desktop pilot

Run `npm run db:start`, apply new local migrations with `npx supabase migration up --local`, and start
the site with `DESKTOP_ENABLED=true npm run dev`. Test with the bundled Mailpit inbox or run
`npm run test:integration` and `npm run test:e2e:supabase`. The tests opt in and use the local
Supabase project. The desktop test build uses `STREAMERZ_CLOUD_ORIGIN=http://127.0.0.1:4321` at compile
time. Use the site origin, including its account page, for browser approval.

For hosted staging, apply the migrations first and store the Supabase secret in the Worker as
`SUPABASE_SECRET_KEY`. Set `DESKTOP_ENABLED=true` for device approval and snapshots. Start with
invite-only accounts on the same HTTPS origin as the Worker API. The desktop refresh and access
credentials are distinct from the browser's Supabase session. Use the Account Hub's Devices tab
to revoke an install. Set `DESKTOP_BACKUP_WRITES_ENABLED=false` to pause desktop uploads while
keeping existing snapshots readable.

The first desktop snapshot format covers theme, language and animations. A desktop POST sends
the snapshot as UTF-8 JSON text inside `payload` with a UUID `idempotency_key`. Restore checks the
server's SHA-256 digest against those exact bytes. Older browser snapshots are listed separately
and remain available through the Account Hub.

Use the [protected pack pilot guide](PACKS.md) to sign and register a private creator-granted pack.

### Kick OAuth token helper

Kick requires the app's `client_secret` on both PKCE authorization-code exchange and token refresh. The Worker provides a stateless helper (`POST /api/v1/kick/token` and `POST /api/v1/kick/refresh`) that adds the secret, validates inputs and Kick's response, and returns the tokens without storing or logging them. It works signed out (no Streamerz account required), rejects requests with a browser `Origin` header, and enforces per-IP rate limiting via `KICK_EDGE_LIMIT`.

- `KICK_ENABLED`: set to `true` to enable both routes (default `false`, returning `404`).
- `KICK_CLIENT_ID`: public Kick OAuth application client ID.
- `KICK_CLIENT_SECRET`: confidential Kick OAuth client secret (store in production via `npx wrangler secret put KICK_CLIENT_SECRET`).
- `KICK_REDIRECT_URIS`: comma-separated exact redirect URI allowlist (default `http://127.0.0.1:45563/callback`).

## API routes

| Route | Access | Purpose |
| --- | --- | --- |
| `GET /healthz` | Public | Worker readiness and config sanity |
| `GET /api/pilot` | Public | Account service status, open-signup flag, contact, and browser Supabase config when enabled |
| `GET /api/releases/latest` | Public | Latest stable desktop release tag, read from GitHub |
| `GET /api/v1/capabilities` | Public | What the desktop may use: accounts, setup backups, Kick follows and OAuth helpers |
| `GET /api/marketplace` | Public | Browse published creator listings (masks paid configs until unlocked) |
| `GET / PUT / DELETE /api/backup-interest` | Signed-in | Record or withdraw cloud backup beta interest |
| `GET / PUT /api/profile` | Signed-in | Read or update `@handle`, display name, bio, and creator toggle |
| `GET /api/designs`, `PUT / DELETE /api/designs/:id` | Signed-in | Save, list, and delete multi-template Studio overlays (max 50) |
| `PUT / DELETE /api/designs/:id/grants` | Signed-in | Grant or revoke private overlay access by `@handle` or UUID |
| `POST / DELETE /api/marketplace`, `POST /:id/claim`, `PUT / DELETE /:id/grants` | Signed-in | Publish packs (max 25), claim free packs, grant/revoke creator unlocks |
| `GET /api/entitlements` | Signed-in | List your published listings and unlocked packs |
| `GET / POST /api/backups`, `GET / DELETE /api/backups/:id` | Signed-in | Store portable JSON backups (100 KB max, 5 slots, blocks secrets) |
| `GET /api/connections`, `DELETE /api/connections/:provider` | Signed-in | Inspect or disconnect managed OAuth channel connections (`PUT` returns 501 until real OAuth ships) |
| `GET /api/devices`, `POST /api/devices/pair`, `DELETE /api/devices/:id` | Signed-in | Pair (max 20 active) and individually revoke desktop Streamerz instances |
| `POST /api/v1/desktop/pair/start`, `POST /api/v1/desktop/token` | PKCE or refresh grant | Initiate device approval and exchange or rotate device credentials |
| `GET /api/v1/desktop/pair/:id`, `POST /api/v1/desktop/pair/:id/approve`, `POST /api/v1/desktop/pair/:id/deny` | Signed-in browser | View and decide a pending device request |
| `GET /api/v1/desktop/account`, `DELETE /api/v1/desktop/session` | Device session | Read the paired account or sign this device out |
| `GET / POST /api/v1/desktop/backups`, `GET /api/v1/desktop/backups/:id` | Device session | List, save and retrieve portable snapshots |
| `GET /api/v1/desktop/packs`, `GET /api/v1/desktop/packs/:id` | Device session and grant | List and fetch reviewed, signed desktop packs when enabled |
| `POST /api/v1/kick/token`, `POST /api/v1/kick/refresh` | Desktop app (no `Origin`) | Stateless Kick OAuth PKCE code exchange and token refresh when `KICK_ENABLED=true` |
| `POST /api/v1/streamlabs/token`, `/refresh`, `POST /api/v1/streamelements/token`, `/refresh` | Desktop app (no `Origin`) | The same helper for Streamlabs and StreamElements, each behind its own `_ENABLED` switch |
| `POST /api/v1/kick/events`, `GET /api/v1/desktop/kick/follows/:broadcaster` | Kick's signature; device session and account feature | Receive Kick's follow webhook and relay it to the paired desktop when `KICK_FOLLOWS_ENABLED=true` |
| `/api/v1/desktop/setup/...` | Device session | Sealed setup backups when enabled ([PLAN.md](PLAN.md#streamerz-1150-online-setup-backups)) |

## Desktop content

Guides and installer downloads follow the latest desktop release. The links to its README and overlay docs are pinned to the release in `src/lib/release.js`. Notices live in [public/licenses](public/licenses/).

### Encrypted desktop setup backups

Separate from the 100 KB preferences snapshots. The desktop seals the manifest and every part, so the
service sees only sizes, hashes, dates and categories, and cannot recover a lost passphrase. Off until
the migration is applied, a private R2 bucket is bound as `SETUP_BACKUPS` and `SETUP_BACKUP_ENABLED=true`
is set. Plans, limits, the steps to turn it on and the cost are in [PLAN.md](PLAN.md#streamerz-1150-online-setup-backups).
