// Runs the full Cloudflare Wrangler local runtime against built dist/
// wired to either .dev.vars (hosted Supabase), local Supabase CLI (`npm run db:start`), or static-only mode.
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveSupabaseEnv } from "./supabase-env.mjs";

const build = spawn("npm", ["run", "build"], { stdio: "inherit" });
const buildCode = await new Promise((resolveCode) => build.on("close", resolveCode));
if (buildCode !== 0) process.exit(buildCode ?? 1);

const resolved = resolveSupabaseEnv();
console.log(`[edge] Starting Wrangler dev (mode: ${resolved.source})`);
if (resolved.mailpitUrl) {
  console.log(`[edge] Mailpit inbox: ${resolved.mailpitUrl}`);
}

// Worker secrets must stay out of the Wrangler command line and its binding table.
const scratch = await mkdtemp(join(tmpdir(), "streamerz-wrangler-"));
const envFile = join(scratch, "bindings.env");
const bindings = Object.entries(resolved.env)
  .filter(([, value]) => value !== undefined && value !== null)
  .map(([name, value]) => `${name}=${JSON.stringify(value)}`)
  .join("\n");
await writeFile(envFile, bindings + "\n", { mode: 0o600 });
const wrangler = spawn("npx", ["wrangler", "dev", "--local", "--env-file", envFile], { stdio: "inherit" });

const cleanup = () => {
  wrangler.kill("SIGTERM");
};
process.on("SIGINT", cleanup);
process.on("SIGTERM", cleanup);

wrangler.on("error", (error) => {
  console.error("[edge] Unable to start Wrangler.", error.message);
});
wrangler.on("close", async (code, signal) => {
  await rm(scratch, { recursive: true, force: true });
  process.exitCode = code ?? (signal === "SIGINT" || signal === "SIGTERM" ? 0 : 1);
});
