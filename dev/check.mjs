// Unified single-command verification runner for humans and AI agents.
// Usage: npm run check
// Automatically includes real PostgreSQL 17 + GoTrue + Mailpit + Playwright Supabase suites
// whenever local Supabase CLI (`npm run db:start`) is running.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readLocalSupabaseStatus } from "./supabase-env.mjs";

const chromiumPath =
  process.env.CHROMIUM_PATH ||
  ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome"].find((p) =>
    existsSync(p),
  ) ||
  "";

const env = {
  ...process.env,
  TMPDIR: "/tmp",
  ...(chromiumPath ? { CHROMIUM_PATH: chromiumPath } : {}),
};

const localSupabase = readLocalSupabaseStatus();

const steps = [
  ["Unit, SQL RLS, Templates & Copy tests", "npm", ["test"]],
  ["MCP adapter tests", "npm", ["--prefix", "mcp", "test"]],
  [
    "Chrome Modern Web Guidance legacy-scan",
    "npx",
    ["--yes", "modern-web-guidance@latest", "legacy-scan", "src", "public"],
  ],
  ["Astro build & Playwright E2E (375px + 1280px)", "npm", ["run", "test:browser"]],
  ["Cloudflare Worker deploy dry-run", "npx", ["wrangler", "deploy", "--dry-run"]],
];

if (localSupabase) {
  steps.push(
    ["Real PostgreSQL 17 pgTAP tests (supabase test db)", "npm", ["run", "test:db"]],
    ["Live Supabase security & PostgREST audit", "npm", ["run", "supabase:check"]],
    ["Real Supabase + Mailpit HTTP integration suite", "npm", ["run", "test:integration"]],
    ["Real Supabase + Mailpit Playwright browser E2E", "npm", ["run", "test:e2e:supabase"]],
  );
} else {
  console.log("Note: Local Supabase CLI is not running; skipping real Postgres/Mailpit suites.");
  console.log("Start it with `npm run db:start` to include pgTAP, live GoTrue/Mailpit integration, and browser E2E.");
}

let failed = false;
const startAll = performance.now();

for (const [label, cmd, args] of steps) {
  const t0 = performance.now();
  console.log(`\n=== ${label} ===`);
  const res = spawnSync(cmd, args, { stdio: "inherit", env });
  const secs = ((performance.now() - t0) / 1000).toFixed(1);
  if (res.status !== 0) {
    console.error(`FAIL (${secs}s): ${label}`);
    failed = true;
    break;
  }
  console.log(`PASS (${secs}s): ${label}`);
}

const total = ((performance.now() - startAll) / 1000).toFixed(1);
console.log(`\n${failed ? "CHECK FAILED" : "ALL CHECKS PASSED"} in ${total}s.`);
process.exit(failed ? 1 : 0);
