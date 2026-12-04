// Runs the full Cloudflare Wrangler local runtime against built dist/
// wired to either .dev.vars (hosted Supabase), local Supabase CLI (`npm run db:start`), or static-only mode.
import { spawn } from "node:child_process";
import { resolveSupabaseEnv } from "./supabase-env.mjs";

const build = spawn("npm", ["run", "build"], { stdio: "inherit" });
const buildCode = await new Promise((resolveCode) => build.on("close", resolveCode));
if (buildCode !== 0) process.exit(buildCode ?? 1);

const resolved = resolveSupabaseEnv();
console.log(`[edge] Starting Wrangler dev (mode: ${resolved.source})`);
if (resolved.mailpitUrl) {
  console.log(`[edge] Mailpit inbox: ${resolved.mailpitUrl}`);
}

const args = ["wrangler", "dev", "--local"];
for (const [k, v] of Object.entries(resolved.env)) {
  if (v !== undefined && v !== null) args.push("--var", `${k}:${v}`);
}

const wrangler = spawn("npx", args, { stdio: "inherit" });

const cleanup = () => {
  wrangler.kill("SIGTERM");
};
process.on("SIGINT", cleanup);
process.on("SIGTERM", cleanup);

wrangler.on("close", (code) => {
  process.exit(code ?? 0);
});
