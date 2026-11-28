import { spawn } from "node:child_process";
import { startLocalSupabase } from "./local-supabase.mjs";

const SUPABASE_PORT = Number(process.env.LOCAL_SUPABASE_PORT || 18788);

const build = spawn("npm", ["run", "build"], { stdio: "inherit" });
const buildCode = await new Promise((resolve) => build.on("close", resolve));
if (buildCode !== 0) process.exit(buildCode ?? 1);

const { server, db } = await startLocalSupabase(SUPABASE_PORT);

const wrangler = spawn(
  "npx",
  [
    "wrangler",
    "dev",
    "--local",
    "--var", "PILOT_ENABLED:true",
    "--var", "ALLOW_LOCAL_SUPABASE:true",
    "--var", "LOCAL_DEV_MODE:true",
    "--var", "PILOT_CONTACT:dev@streamerz.local",
    "--var", `SUPABASE_URL:http://127.0.0.1:${SUPABASE_PORT}`,
    "--var", "SUPABASE_PUBLISHABLE_KEY:sb_publishable_localdev",
  ],
  { stdio: "inherit" },
);

const cleanup = async () => {
  wrangler.kill("SIGTERM");
  server.close();
  await db.close();
};
process.on("SIGINT", cleanup);
process.on("SIGTERM", cleanup);

wrangler.on("close", async (code) => {
  server.close();
  await db.close();
  process.exit(code ?? 0);
});
