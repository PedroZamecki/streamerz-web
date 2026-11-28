# Streamerz Web

Public website, interactive Overlay Studio, 24-pack overlay catalog, Creator Marketplace, and account backend for Streamerz.

- **Public site (zero backend needed):** Homepage, desktop downloads, install/overlay/automation guides, all 24 official desktop overlays, and full multi-template Overlay Studio `.streamerz` export work with `PILOT_ENABLED=false` and zero credentials.
- **Full local MVP stack (`npm run dev`):** Boots real PostgreSQL via PGlite (`dev/local-supabase.mjs`), runs all SQL migrations in `supabase/migrations/` with real Row Level Security, seeds demo creator and streamer accounts, builds Astro, and starts Cloudflare Wrangler locally.
- **Production architecture:** Static Astro output in `dist/` + Cloudflare Worker (`service/worker.mjs`) + Supabase Auth and PostgreSQL (`private` schema + `security invoker` RPCs). See [AGENTS.md](AGENTS.md) for concrete web dev rules and [PLAN.md](PLAN.md) for the production launch roadmap.

## Run locally

Requires Node 22.23.4 or newer:

```sh
npm ci
npm run dev
```

`npm run dev` starts the fast HMR dev stack:
1. Local PostgreSQL (PGlite) on `http://127.0.0.1:18788`, persisted to `.local-db/pglite/` with seeded accounts (`alice@streamerz.local`, `bob@streamerz.local`, `studio@streamerz.local`, OTP code `123456`).
2. Local Node API server running the exact `service/worker.mjs` `handle()` on `http://127.0.0.1:18787`.
3. Astro Dev Server with instant Vite HMR on `http://127.0.0.1:4321`, proxying `/api/*`, `/healthz`, and `/_local-supabase/*`.

To test inside the full Cloudflare Wrangler local runtime against built `dist/`, run `npm run dev:edge`.

## Verification

Run everything in one command:

```sh
npm run check
```

This runs unit, PGlite RLS, fullstack HTTP-to-Postgres, `.streamerz` template ZIP, copy/icon lint, MCP tests, Chrome Modern Web Guidance `legacy-scan`, Astro build, Playwright E2E (375px and 1280px), and `wrangler deploy --dry-run`.

## API routes

| Route | Access | Purpose |
| --- | --- | --- |
| `GET /healthz` | Public | Worker readiness and config sanity |
| `GET /api/pilot` | Public | Account service status, contact, and browser Supabase config when enabled |
| `GET /api/marketplace` | Public | Browse published creator listings (works gracefully when accounts are closed) |
| `GET / PUT / DELETE /api/backup-interest` | Signed-in | Record or withdraw cloud backup beta interest |
| `GET / PUT /api/profile` | Signed-in | Read or update `@handle`, display name, bio, and creator toggle |
| `GET /api/designs`, `PUT / DELETE /api/designs/:id` | Signed-in | Save, list, and delete multi-template Studio overlays |
| `PUT / DELETE /api/designs/:id/grants` | Signed-in | Grant or revoke private overlay access by `@handle` or UUID |
| `POST / DELETE /api/marketplace`, `POST /:id/claim`, `PUT / DELETE /:id/grants` | Signed-in | Publish packs, claim free packs, grant/revoke creator unlocks |
| `GET /api/entitlements` | Signed-in | List your published listings and unlocked packs |
| `GET / POST /api/backups`, `GET / DELETE /api/backups/:id` | Signed-in | Store portable JSON backups (100 KB max, 5 slots, blocks secrets) |
| `GET /api/connections`, `PUT / DELETE /api/connections/:provider` | Signed-in | Manage Twitch, Kick, YouTube, TikTok, and Spotify channel connections |
| `GET /api/devices`, `POST /api/devices/pair`, `DELETE /api/devices/:id` | Signed-in | Pair and individually revoke desktop Streamerz instances |

## Database migrations

Apply in order inside your Supabase project SQL editor:

1. `supabase/migrations/001_backup_interest.sql`
2. `supabase/migrations/002_platform_mvp.sql`

Keep the `private` schema outside Supabase's exposed Data API schemas. `private.oauth_credentials` has zero grants for `anon` or `authenticated`.

## Verification

```sh
npm test
npm --prefix mcp test
npx --yes modern-web-guidance@latest legacy-scan src public
CHROMIUM_PATH=/usr/bin/chromium npm run verify
```

## Desktop content

Screenshots and automation docs are pinned to desktop release [v1.10.1](https://github.com/PedroZamecki/streamerz/releases/tag/v1.10.1). Notices live in [public/licenses](public/licenses/).
