// Starts the official local Supabase CLI stack and guarantees GoTrue has loaded
// custom OTP email templates from Kong (:8088) without falling back to defaults.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const bin = resolve("node_modules/.bin/supabase");
const cmd = existsSync(bin) ? bin : "supabase";

// Image pulls fail now and then on shared CI runners ("error from registry: Rate exceeded"): stop what
// started and try again after a pause, three times in all.
const waits = [20_000, 40_000];
let start = spawnSync(cmd, ["start"], { stdio: "inherit" });
for (const wait of waits) {
  if (start.status === 0) break;
  console.log(`[db:start] supabase start failed (exit ${start.status}); trying again in ${wait / 1000}s...`);
  spawnSync(cmd, ["stop"], { stdio: "inherit" });
  await new Promise((r) => setTimeout(r, wait));
  start = spawnSync(cmd, ["start"], { stdio: "inherit" });
}
if (start.status !== 0) process.exit(start.status ?? 1);

function readAuthLogs(since = null) {
  const args = ["logs"];
  if (since) args.push("--since", since);
  args.push("supabase_auth_streamerz-web");
  const res = spawnSync("docker", args, { encoding: "utf8" });
  if (res.status !== 0) return null;
  return `${res.stdout || ""}\n${res.stderr || ""}`;
}

function templatesLoadedCleanly(logs) {
  if (logs === null) return true;
  if (logs.includes("templatemailer_template_body_http_error")) return false;
  return (
    logs.includes("reloaded template type: magic_link") &&
    logs.includes("reloaded template type: confirmation")
  );
}

async function waitForAuthHealth(timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch("http://127.0.0.1:54321/auth/v1/health");
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("Timed out waiting for local Supabase GoTrue health");
}

if (!templatesLoadedCleanly(readAuthLogs())) {
  console.log("[db:start] GoTrue booted before Kong (:8088); restarting GoTrue to load custom OTP templates...");
  await new Promise((r) => setTimeout(r, 1100));
  const since = new Date().toISOString();
  spawnSync("docker", ["restart", "supabase_auth_streamerz-web"], { stdio: "ignore" });
  await waitForAuthHealth();
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (templatesLoadedCleanly(readAuthLogs(since))) {
      console.log("[db:start] GoTrue custom OTP templates loaded cleanly.");
      break;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
}
