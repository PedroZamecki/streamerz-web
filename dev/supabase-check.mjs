// Live non-destructive verification audit for hosted (staging/prod) or local Supabase projects.
// Usage:
//   npm run supabase:check
//   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_PUBLISHABLE_KEY=sb_publishable_... npm run supabase:check
//   WORKER_URL=https://streamerz.streamerz-web.workers.dev npm run supabase:check
import { resolveSupabaseEnv } from "./supabase-env.mjs";

const resolved = resolveSupabaseEnv();
const supabaseUrl = process.env.SUPABASE_URL || resolved.env.SUPABASE_URL;
const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY || resolved.env.SUPABASE_PUBLISHABLE_KEY;
const workerUrl = process.env.WORKER_URL || "";

if (!supabaseUrl || !publishableKey) {
  console.error("No Supabase configuration found.");
  console.error("Either start local Supabase (`npm run db:start`) or set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY (in .dev.vars or env).");
  process.exit(1);
}

const origin = new URL(supabaseUrl).origin;
let failures = 0;

async function check(label, fn) {
  try {
    const detail = await fn();
    console.log(`PASS: ${label}${detail ? ` (${detail})` : ""}`);
  } catch (err) {
    failures++;
    console.error(`FAIL: ${label} -> ${err.message}`);
  }
}

console.log(`Auditing Supabase target: ${origin} (source: ${resolved.source})\n`);

await check("GoTrue Auth /auth/v1/health reachable", async () => {
  const res = await fetch(`${origin}/auth/v1/health`, {
    headers: { apikey: publishableKey },
    redirect: "manual",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return `HTTP ${res.status}`;
});

await check("PostgREST does NOT expose private.profiles", async () => {
  const res = await fetch(`${origin}/rest/v1/profiles`, {
    headers: { apikey: publishableKey, "Accept-Profile": "private" },
    redirect: "manual",
  });
  if (res.status === 200) throw new Error("private.profiles returned 200! Remove private from exposed schemas.");
  return `blocked with HTTP ${res.status}`;
});

await check("PostgREST does NOT expose private.oauth_credentials", async () => {
  const res = await fetch(`${origin}/rest/v1/oauth_credentials`, {
    headers: { apikey: publishableKey, "Accept-Profile": "private" },
    redirect: "manual",
  });
  if (res.status === 200) throw new Error("private.oauth_credentials returned 200!");
  return `blocked with HTTP ${res.status}`;
});

await check("Anonymous browse_marketplace RPC works and masks paid configs", async () => {
  const res = await fetch(`${origin}/rest/v1/rpc/browse_marketplace`, {
    method: "POST",
    headers: { apikey: publishableKey, "Content-Type": "application/json" },
    body: JSON.stringify({ p_category: null, p_platform: null, p_search: null }),
    redirect: "manual",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  const rows = await res.json();
  if (!Array.isArray(rows)) throw new Error("Expected JSON array");
  for (const row of rows) {
    if (row.price_cents > 0 && Object.keys(row.config || {}).length > 0) {
      throw new Error(`Paid listing ${row.slug} leaked config to anon!`);
    }
  }
  return `${rows.length} published listings`;
});

await check("Anonymous callers rejected by get_profile RPC", async () => {
  const res = await fetch(`${origin}/rest/v1/rpc/get_profile`, {
    method: "POST",
    headers: { apikey: publishableKey, "Content-Type": "application/json" },
    body: "{}",
    redirect: "manual",
  });
  if (res.status !== 401 && res.status !== 403) throw new Error(`Expected 401/403, got ${res.status}`);
  return `HTTP ${res.status}`;
});

await check("Anonymous callers rejected by list_backups RPC", async () => {
  const res = await fetch(`${origin}/rest/v1/rpc/list_backups`, {
    method: "POST",
    headers: { apikey: publishableKey, "Content-Type": "application/json" },
    body: "{}",
    redirect: "manual",
  });
  if (res.status !== 401 && res.status !== 403) throw new Error(`Expected 401/403, got ${res.status}`);
  return `HTTP ${res.status}`;
});

if (workerUrl) {
  const wOrigin = new URL(workerUrl).origin;
  await check(`Worker ${wOrigin}/healthz returns ok`, async () => {
    const res = await fetch(`${wOrigin}/healthz`, { redirect: "manual" });
    const data = await res.json();
    if (!res.ok || data.status !== "ok") throw new Error(`HTTP ${res.status}`);
    return "status=ok";
  });

  await check(`Worker ${wOrigin}/api/pilot matches Supabase config`, async () => {
    const res = await fetch(`${wOrigin}/api/pilot`, { redirect: "manual" });
    const data = await res.json();
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (data.enabled && data.url !== origin) {
      throw new Error(`Worker points to ${data.url}, expected ${origin}`);
    }
    return data.enabled ? `enabled (${data.url}, openSignups=${data.openSignups})` : "PILOT_ENABLED=false";
  });
}

console.log(`\n${failures === 0 ? "ALL SUPABASE CHECKS PASSED" : `${failures} CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
