// Fast live-reloading dev orchestrator:
//   1. Real PostgreSQL (PGlite) with migrations + RLS (:18788)
//   2. Real Cloudflare Worker handle() directly in Node (:18787)
//   3. Astro Dev Server with instant Vite HMR (:4321) proxying /api, /healthz, /_local-supabase
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { startLocalSupabase } from "./local-supabase.mjs";
import { startApiServer } from "./api-server.mjs";

const SUPABASE_PORT = Number(process.env.LOCAL_SUPABASE_PORT || 18788);
const API_PORT = Number(process.env.DEV_API_PORT || 18787);
const ASTRO_PORT = Number(process.env.PORT || 4321);

const { server: dbServer, db } = await startLocalSupabase(SUPABASE_PORT);
const { server: apiServer } = await startApiServer({
  port: API_PORT,
  supabaseUrl: `http://127.0.0.1:${SUPABASE_PORT}`,
});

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
const shutdown = async () => {
  if (closing) return;
  closing = true;
  astro.kill("SIGTERM");
  apiServer.close();
  dbServer.close();
  await db.close();
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

astro.on("close", async (code) => {
  await shutdown();
  process.exit(code ?? 0);
});
