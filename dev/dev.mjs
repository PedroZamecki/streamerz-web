// Fast live-reloading dev orchestrator:
//   1. Resolves real Supabase from .dev.vars or running Supabase CLI (`npm run db:start`)
//   2. Runs exact production Worker handle() in Node (:18787)
//   3. Runs Astro Dev Server with instant Vite HMR (:4321)
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { startApiServer } from "./api-server.mjs";
import { parseDevVars, readLocalSupabaseStatus } from "./supabase-env.mjs";

const API_PORT = Number(process.env.DEV_API_PORT || 18787);
const ASTRO_PORT = Number(process.env.PORT || 4321);

// Local dev accepts any email so new accounts can be tested; production keeps PILOT_OPEN_SIGNUPS opt-in.
process.env.PILOT_OPEN_SIGNUPS ??= "true";

// Show the Google button when the local Supabase has the Google provider on (README: Enable Google sign-in).
if (process.env.PILOT_GOOGLE_ENABLED === undefined && parseDevVars().PILOT_GOOGLE_ENABLED === undefined) {
  const local = readLocalSupabaseStatus();
  const settings = local && await fetch(`${local.apiUrl}/auth/v1/settings`, {
    headers: { apikey: local.publishableKey },
    signal: AbortSignal.timeout(3000),
  }).then((response) => response.ok ? response.json() : null).catch(() => null);
  if (settings?.external?.google) process.env.PILOT_GOOGLE_ENABLED = "true";
}

const { server: apiServer, resolved } = await startApiServer({
  port: API_PORT,
  publicOrigin: `http://127.0.0.1:${ASTRO_PORT}`,
});

if (resolved.source === "local-supabase") {
  console.log(`[supabase] Connected to local Supabase CLI: ${resolved.env.SUPABASE_URL}`);
  console.log(`[supabase] Test accounts: http://127.0.0.1:${ASTRO_PORT}/dev/`);
  if (resolved.studioUrl) console.log(`[supabase] Studio UI:  ${resolved.studioUrl}`);
  if (resolved.mailpitUrl) console.log(`[supabase] Mailpit UI: ${resolved.mailpitUrl} (read OTP codes here)`);
} else if (resolved.source === "env") {
  console.log(`[supabase] Connected via .dev.vars / env: ${resolved.env.SUPABASE_URL}`);
} else {
  console.log("[supabase] Running in static-only mode (PILOT_ENABLED=false).");
  console.log("[supabase] To test accounts locally with real Postgres + GoTrue + Mailpit, run: npm run db:start");
}

const astroBin = resolve("node_modules/.bin/astro");
const astro = spawn(
  astroBin,
  ["dev", "--host", "127.0.0.1", "--port", String(ASTRO_PORT), "--ignore-lock"],
  {
    stdio: "inherit",
    env: { ...process.env, DEV_API_ORIGIN: `http://127.0.0.1:${API_PORT}` },
  },
);

let closing = false;
const shutdown = () => {
  if (closing) return;
  closing = true;
  astro.kill("SIGTERM");
  apiServer.close();
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

astro.on("close", (code) => {
  shutdown();
  process.exit(code ?? 0);
});
