# Streamerz Web engineering rules

Short, concrete rules for humans and agents working on `streamerz-web`.

## Quick start (DX)

| Command | What it runs |
| --- | --- |
| `npm run dev` | Instant HMR dev stack: PGlite Postgres (`:18788`) + Worker API (`:18787`) + Astro HMR (`:4321`) |
| `npm run dev:edge` | Full Cloudflare Wrangler local runtime against built `dist/` + PGlite |
| `npm test` | Fast Node suite (~3s): DB RLS, Worker contract, fullstack HTTP-to-Postgres, ZIP templates, copy/icon lint |
| `npm run check` | Complete verification: `npm test` + MCP tests + Chrome Modern Web `legacy-scan` + Astro build + Playwright (375px & 1280px) + Wrangler dry-run |

## Repo map

- `src/layouts/Page.astro`: Root layout, Streamerz logo, floating liquid-glass nav, theme popover, `<GlassFilter />`.
- `src/components/Icon.astro` & `src/lib/icons.js`: Single Lucide icon registry for SSR and client DOM (`iconEl()`). Never hand-write raw SVG paths or `innerHTML` for icons.
- `src/components/GlassFilter.astro`: GPU SVG optical displacement filters (`#liquid-glass-lens`, `#liquid-glass-pill`) with automatic frosted/solid CSS fallbacks.
- `src/styles/site.css`: Shared layered CSS. Home, Studio, and Marketplace import their own route styles.
- `src/pages/`: `index.astro`, `studio.astro`, `marketplace.astro`, `account.astro`, `pilot.astro`, `guides/`, `privacy.astro`, `terms.astro`, `sitemap.xml.ts`, `robots.txt.ts`, `404.astro`.
- `service/worker.mjs`: Pure, edge-compatible Cloudflare Worker API (`redirect: "manual"` + 3xx rejection).
- `supabase/migrations/`: Ordered PostgreSQL migrations (`001`..`002`) in `private` schema with RLS + `public.*` `security invoker` RPCs.
- `dev/`: `dev.mjs` (HMR orchestrator), `api-server.mjs`, `local-supabase.mjs` (PGlite), `check.mjs`.

## UI, Icons & Liquid Glass rules

- **Icon-first, minimal copy:** Use Lucide icons (`<Icon />` / `iconEl()`) anywhere an icon communicates the action. Keep headlines punchy and descriptions to one short line. Never use em dashes or en dashes anywhere.
- **Branding:** Site favicon and header use the official Streamerz logo (`public/images/streamerz.svg` / `streamerz-light.svg`). Only T3 Code's project icon uses `public/images/t3-web-icon.svg` (Streamerz logo + `WEB` tag).
- **Liquid glass with graceful fallback:** Use `.liquid-bar`, `.liquid-panel`, `.liquid-card`, `.liquid-pill`, `dialog.liquid-modal`, `.liquid-popover`. Chromium GPU gets SVG `feDisplacementMap` refraction (`backdrop-filter: url(#...)`), other browsers fall back to frosted blur, and `prefers-reduced-transparency: reduce` falls back to opaque surfaces.
- **Chrome Modern Web Guidance:** Default to the system theme via `<meta name="color-scheme" content="light dark">` + `light-dark()` + `color-mix(in oklab, ...)`. Use native `<dialog>`, `[popover]`, `<details>::details-content`, `@view-transition`, `replaceChildren()` (never `innerHTML = ""`), declarative `command`/`commandfor`, `:focus-visible`, `prefers-reduced-motion`, and `@media (forced-colors: active)`. Keep `legacy-scan` at **0 findings**.
- **Strict CSP (`script-src 'self'`):** Never rely on Astro inlining tiny `<script>` tags on pages with no imports. Put shared tiny DOM scripts in `public/ui.js` (`defer`) and FOUC theme init in `public/theme.js` (`blocking="render"`).

## Database, security & testing rules

- **Static first:** Public pages, Studio `.streamerz` export, and the 24 official overlays must work with `PILOT_ENABLED=false` and zero credentials.
- **RLS everywhere:** Every table lives in `private` with RLS enabled and `auth.uid()` ownership. `private.oauth_credentials` has zero `anon`/`authenticated` grants. Backups cap at 100 KB and block tokens, secrets, JWTs, and cookies.
- **Real tests:** Every migration needs PGlite multi-user RLS tests (`tests/database.test.mjs`), every API route needs fullstack HTTP-to-Postgres coverage (`tests/fullstack.test.mjs`) and Worker validation (`tests/worker.test.mjs`), and every UI flow must pass Playwright at 375px and 1280px with zero page or console errors. Run `npm run check` before committing.
