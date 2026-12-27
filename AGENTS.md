# Streamerz Web engineering rules

Short, concrete rules for humans and agents working on `streamerz-web`.

## Quick start (DX)

| Command | What it runs |
| --- | --- |
| `npm run db:start` | Official local Supabase CLI in Docker (Postgres 17, GoTrue, PostgREST, Studio `:54323`, Mailpit `:54324`) |
| `npm run dev` | Instant HMR dev stack: Worker API (`:18787`) + Astro HMR (`:4321`) wired to local Supabase or `.dev.vars` |
| `npm run dev:edge` | Full Cloudflare Wrangler local runtime against built `dist/` + Supabase |
| `npm test` | Fast Node suite (~2s): PGlite SQL RLS, Worker contract, ZIP templates, copy/icon lint |
| `npm run test:db` | Real PostgreSQL 17 pgTAP suite (`supabase/tests/rls_and_rpc.sql`) |
| `npm run test:integration` | Real HTTP -> Worker -> GoTrue + Mailpit OTP -> PostgREST -> Postgres 17 integration tests |
| `npm run test:e2e:supabase` | Real Playwright browser E2E logging in via live Mailpit OTP emails |
| `npm run feature -- grant\|revoke\|list <email or id> kick_follows` | Turn an account feature on or off by hand. Uses `SUPABASE_URL` + `SUPABASE_SECRET_KEY` from the shell (hosted project: set them only in that shell, never commit them), else the local stack |
| `npm run supabase:check` | Non-destructive security & PostgREST exposure audit for local or hosted Supabase |
| `npm run check` | Complete verification: `npm test` + MCP + `legacy-scan` + Astro + Playwright + Wrangler dry-run (+ all real Supabase suites when `db:start` is active) |

## Repo map

- `src/layouts/Page.astro`: Root layout: logo, header, theme and language popovers, search dialog.
- `src/components/Home.astro`, `src/styles/home.css`: The home page, one idea per screen, each with a line that says what it is. `src/lib/field.js` is the WebGL2 particle engine behind it: an element with `data-field` (`text`, `logos`, `mark`) is a shape the points build. Its canvas lies on the page (`Field.astro`), and the scroll itself flies the points between shapes (`field-scroll.js`), so they are never behind it. Behind text they fade away, and the dust stays faint, darker in the light theme. `show.js` starts it. The sections: `stage.js` puts a live stream together (game, camera, the real overlay page), `machine.js` is "When this, do that." (seven moments, each step happens on that stream), `formats.js` is the wide and tall stream side by side, `ask.js` is "Or just ask for it." (requests in plain words that add to a bare stream), `feed.js` the one chat, `sets-live.js` the running overlays, `camera.js` the visitor's camera.
- `src/lib/search.js`, `src/pages/search/[locale].json.ts`: Search over pages, guides, overlays, triggers and sub-actions (Ctrl K or `/`).
- `src/components/Icon.astro` & `src/lib/icons.js`: Single Lucide icon registry for SSR and client DOM (`iconEl()`). Never hand-write raw SVG paths or `innerHTML` for icons.
- `src/styles/site.css`: Shared layered CSS and the zinc colours. The home page, Overlays and Account import their own route styles.
- `src/pages/`: `index.astro`, `marketplace.astro` (named Overlays on the site; `/studio/`, the generator that used to be here, redirects to it), `account.astro`, `pilot.astro`, `guides/`, `privacy.astro`, `terms.astro`, `sitemap.xml.ts`, `robots.txt.ts`, `404.astro`.
- `src/lib/locale.js`: language negotiation shared by `servePage()` in the Worker and `dev/language-plugin.mjs`. People keep one URL per page in any language. The `portuguese-pages` integration in `astro.config.mjs` builds each page again as a route under `/pt-br/...`, so search engines find both languages (`hreflang` and the sitemap name them).
- `src/lib/guides.js`, `guide-source.js`, `markdown.js`, `guide-live.js`: guides rendered from the desktop repository's Markdown at build time and refreshed in the browser on a newer release. Translations kept here go in `src/guides/` (`docs/NAME.pt-BR.md`).
- `service/worker.mjs`: Pure, edge-compatible Cloudflare Worker API (`redirect: "manual"` + 3xx rejection). Zero mock auth or local dev backdoors.
- `supabase/`: Official Supabase CLI config (`config.toml`), timestamped migrations (`migrations/`), local dev seed (`seed.sql`), and real PostgreSQL 17 pgTAP tests (`tests/rls_and_rpc.sql`).
- `dev/`: `dev.mjs`, `api-server.mjs`, `start-local.mjs`, `supabase-env.mjs`, `supabase-check.mjs`, `check.mjs`. After the desktop's overlays change: `sync-sets.mjs` copies the full sets into `public/sets` (never edit them there), `overlay-pictures.mjs PORT` photographs every overlay for the Overlays page, and `og-card.mjs URL` the link preview.

## UI rules

- **The app's look:** zinc greys, Geist and Geist Mono, thin borders, small radii, like Streamerz itself. Colour comes from what is shown: overlays, streams and logos. Light and dark are both first class.
- **Least text that still explains:** Show the thing working and say what it is. Someone who has never heard of Streamerz must understand every section: a short heading, one or two plain sentences, and a label for anything that moves or makes a sound. Never show a word from the app alone ("Raid 250"), and never write filler. Use Lucide icons (`<Icon />` / `iconEl()`) anywhere an icon communicates the action. Never use em dashes or en dashes anywhere.
- **Technology is the decoration:** The home page's effects do something real (chat commands, live overlays, the visitor's camera). They keep 60 fps by drawing fewer points when slow, rest when the page is hidden, hold still with `prefers-reduced-motion`, and without WebGL2 the plain text and pictures are there.
- **Show it running, not a picture of it:** what Streamerz does is shown by doing it (a live overlay page, a step that runs). A still picture is only the base of a live stage, or what is there before the scripts run.
- **Don't count what it can do:** a number makes it sound finite. Say anything, and show blocks that keep combining.
- **Overlays look made by hand:** real materials (museum pieces, prints, cloth, paper, drawn pixels) and a display font with character. No dark boxes with a coloured edge. Sample cameras are in `public/images/cameras`, matched to each set in `src/lib/sets.js`; sample viewers have made-up names, never a real person's.
- **Branding:** Site favicon and header use the official Streamerz logo (`public/images/streamerz.svg` / `streamerz-light.svg`). Only T3 Code's project icon uses `public/images/t3-web-icon.svg` (Streamerz logo + `WEB` tag).
- **Chrome Modern Web Guidance:** Default to the system theme via `<meta name="color-scheme" content="light dark">` + `light-dark()` + `color-mix(in oklab, ...)`. Use native `<dialog>`, `[popover]`, `<details>::details-content`, `@view-transition`, `replaceChildren()` (never `innerHTML = ""`), declarative `command`/`commandfor`, `:focus-visible`, `prefers-reduced-motion`, and `@media (forced-colors: active)`. Keep `legacy-scan` at **0 findings**.
- **Strict CSP (`script-src 'self'`):** Never rely on Astro inlining tiny `<script>` tags on pages with no imports. Put shared tiny DOM scripts in `public/ui.js` (`defer`) and FOUC theme init in `public/theme.js` (`blocking="render"`).

## Database, security & testing rules

- **Static first:** Public pages and the official overlays must work with `PILOT_ENABLED=false` and zero credentials.
- **RLS everywhere:** Every table lives in `private` with RLS enabled and `auth.uid()` ownership. `private.oauth_credentials` has zero `anon`/`authenticated` grants. Backups cap at 100 KB and block tokens, secrets, JWTs, and cookies.
- **Account features:** `private.account_features` holds what the owner turns on by hand (`kick_follows`); only the service role writes it (`npm run feature`), its owner reads it, and the desktop gets it as `features` in `GET /api/v1/desktop/account`.
- **Real tests:** Never fake Supabase Auth or PostgREST with hand-rolled mocks. Every migration needs SQL RLS tests (`tests/database.test.mjs`) and real PostgreSQL 17 pgTAP tests (`supabase/tests/rls_and_rpc.sql`), every API route needs real Supabase + Mailpit integration coverage (`tests/supabase.integration.test.mjs`) and Worker unit validation (`tests/worker.test.mjs`), and every UI flow must pass Playwright at 375px and 1280px with zero page or console errors. Run `npm run check` before committing.

## Recovery

Everything recovers by itself (the full rules: `docs/RECOVERY.md` in `streamerz`). For every change ask what happens when it
drops halfway, never answers, is refused or runs twice.

- Every `fetch` to another service has a time limit, and its failure an answer the desktop can tell apart: one that passes (`502`, `503`, `429` with `Retry-After`) or one that needs a person.
- Writes can be asked for twice: use keys, upserts or a transaction, never a half-finished state.
- A page says what failed and lets the person try again without losing what they typed. It works again when the network is back.
- Each way of failing gets a test.

## CI/CD and merging

- **Pull requests only:** `main` takes no direct commits. Its ruleset requires a pull request whose `ci-ok` gate passed (unit, SQL RLS, static E2E and Wrangler dry-run; real Supabase pgTAP, integration and browser E2E; `npm audit --omit=dev`; conventional commits), merged with a merge commit, no force pushes.
- **Deploys:** Cloudflare Workers Builds deploys production when a pull request merges into `main`; the ruleset requires branches to be up to date, so that is the exact tree `ci-ok` tested. Each pull request also gets a preview build (`Workers Builds: streamerz`), which runs with the production Worker's bindings and secrets. The `Deploy` workflow is the GitHub-side alternative: it runs only after CI passes on main and stays idle until `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are set. Turn off Workers Builds' production deploys before setting them, or both deploy.
- **New CI jobs** go under `needs:` of `ci-ok`, so the ruleset covers them without renaming required checks.

