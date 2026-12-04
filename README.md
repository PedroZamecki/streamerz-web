# Streamerz Web

Public website, interactive Overlay Studio, 24-pack overlay catalog, Creator Marketplace, and account backend for Streamerz.

- **Public site (zero backend needed):** Homepage, desktop downloads, install/overlay/automation guides, all 24 official desktop overlays, and full multi-template Overlay Studio `.streamerz` export work with `PILOT_ENABLED=false` and zero credentials.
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

1. Create a Supabase project (staging or production). In **Project Settings -> Data API**, keep **Exposed schemas** limited to `public` (never expose `private`).
2. Link and push migrations and Auth email templates using the official Supabase CLI:
   ```sh
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   npm run db:push
   npx supabase config push
   ```
3. Configure Auth in Supabase Dashboard:
   - Set **Site URL** and redirect URLs (`/account/`, `/pilot/`) to your Cloudflare Workers URL or custom domain.
   - Configure transactional SMTP for email OTP codes (and Google OAuth provider credentials for identity sign-in).
   - Set **Allow new users to sign up** to match `PILOT_OPEN_SIGNUPS` (`false` for invite-only beta, `true` for public accounts).
4. Audit the live hosted project before turning it on:
   ```sh
   SUPABASE_URL=https://<ref>.supabase.co \
   SUPABASE_PUBLISHABLE_KEY=sb_publishable_... \
   WORKER_URL=https://streamerz.streamerz-web.workers.dev \
   npm run supabase:check
   ```
5. Enable on Cloudflare Workers by setting `PILOT_ENABLED=true`, `PILOT_OPEN_SIGNUPS` (`false` or `true`), `PILOT_CONTACT`, `SUPABASE_URL`, and `SUPABASE_PUBLISHABLE_KEY`, then deploying (`npx wrangler deploy`).

## API routes

| Route | Access | Purpose |
| --- | --- | --- |
| `GET /healthz` | Public | Worker readiness and config sanity |
| `GET /api/pilot` | Public | Account service status, open-signup flag, contact, and browser Supabase config when enabled |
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

## Desktop content

Screenshots and automation docs are pinned to desktop release [v1.10.1](https://github.com/PedroZamecki/streamerz/releases/tag/v1.10.1), while direct installer downloads always point to the latest GitHub release. Notices live in [public/licenses](public/licenses/).
