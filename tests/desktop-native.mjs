import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "@playwright/test";
import { waitForOtpCode } from "./mailpit.mjs";

export const nativeOrigin = "http://127.0.0.1:18841";

async function until(what, predicate, duration = 15_000) {
  const end = Date.now() + duration;
  while (Date.now() < end) {
    const result = await predicate();
    if (result) return result;
    await delay(100);
  }
  throw new Error("Timed out waiting for " + what);
}

async function stop(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const closed = once(child, "exit");
  child.kill("SIGKILL");
  await closed;
}

async function port() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  await new Promise((resolve) => server.close(resolve));
  return address.port;
}

function mcp(child) {
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let next = 0;
  return async (name, args = {}) => {
    child.stdin.write(JSON.stringify({
      jsonrpc: "2.0", id: ++next, method: "tools/call", params: { name, arguments: args },
    }) + "\n");
    const line = await lines.next();
    if (line.done) throw new Error("Streamerz MCP process exited");
    const response = JSON.parse(line.value);
    if (response.error || response.result?.isError) {
      throw new Error(name + " failed: " + (response.error?.message ?? response.result?.content[0].text));
    }
    const value = JSON.parse(response.result.content[0].text);
    assert.notEqual(value.status, "error", JSON.stringify(value));
    return value;
  };
}

// Dev mode keeps its settings in a private temporary copy, so read them from the running app.
async function currentTheme(call) {
  const { data } = await call("core_read", { domain: "settings" });
  return data.theme;
}

async function install(t, binary, theme) {
  const scratch = await mkdtemp(join(tmpdir(), "streamerz-native-install-"));
  let app;
  let client;
  t.after(async () => {
    if (client) await stop(client);
    if (app) await stop(app);
    await rm(scratch, { recursive: true, force: true });
  });
  const config = join(scratch, "preferences.json");
  const opened = join(scratch, "opened-url");
  const ws = await port();
  const http = await port();
  await writeFile(config, JSON.stringify({
    start_hidden: true, locale: "en_US", theme, updates: "ignore",
    instance_name: "Native pilot " + theme,
    websockets: { port: ws }, http: { port: http, autoStart: true },
  }));
  await writeFile(join(scratch, "xdg-open"), '#!/bin/sh\nprintf "%s" "$1" > "$STREAMERZ_TEST_BROWSER"\n', { mode: 0o700 });
  const env = {
    ...process.env, DISPLAY: ":99", XDG_CONFIG_HOME: scratch, STREAMERZ_CONFIG: config,
    PATH: scratch + ":" + process.env.PATH, STREAMERZ_TEST_BROWSER: opened,
    STREAMERZ_DEV: "1", STREAMERZ_DEV_PORT: String(ws), STREAMERZ_URL: `ws://127.0.0.1:${ws}/`,
  };
  delete env.WAYLAND_DISPLAY;
  app = spawn(binary, ["--config", config], { env, stdio: "ignore" });
  client = spawn(binary, ["--mcp"], { env, stdio: ["pipe", "pipe", "ignore"] });
  const call = mcp(client);
  await until("native Streamerz", () => call("core_status").catch(() => null));
  assert.equal(await currentTheme(call), theme, "native fixture loaded its own settings");
  return { call, opened };
}

async function authorize(app, page, email, mailpitUrl, alreadySignedIn) {
  await app.call("core_action", { domain: "accounts", action: "cloud.login" });
  const url = await until("system browser launch", () => readFile(app.opened, "utf8").catch(() => null));
  assert.equal(new URL(url).origin, nativeOrigin);
  await page.goto(url);
  if (!alreadySignedIn) {
    await page.getByLabel("Invited email").fill(email);
    await page.getByRole("button", { name: "Send code" }).click();
    await page.getByLabel("Verification code").fill(await waitForOtpCode(mailpitUrl, email));
    await page.getByRole("button", { name: "Verify" }).click();
  }
  await page.getByRole("button", { name: "Approve device" }).click();
  await until("desktop account approval", async () => {
    const account = await app.call("core_view", { domain: "accounts" });
    return JSON.stringify(account).includes("cloud.logout");
  });
}

async function runConfirmed(app, action) {
  await app.call("core_action", { domain: "accounts", action });
  const prompt = await until(action + " confirmation", async () => {
    const { prompts } = await app.call("prompts");
    return prompts.find(({ kind }) => kind === "confirm");
  });
  await app.call("answer_prompt", { promptId: prompt.id, value: true });
}

export async function nativePilot(t, { binary, email, mailpitUrl, listingId, title }) {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const first = await install(t, binary, "light");
  await authorize(first, page, email, mailpitUrl, false);
  await runConfirmed(first, "cloud.backup");
  const backupId = await until("saved native snapshot", async () => {
    const account = await first.call("core_view", { domain: "accounts" });
    return JSON.stringify(account).match(/cloud\.restore:([a-f0-9-]{36})/)?.[1];
  });
  const second = await install(t, binary, "dark");
  await authorize(second, page, email, mailpitUrl, true);
  await runConfirmed(second, "cloud.restore:" + backupId);
  const restored = await until("restore result", async () => {
    const { prompts } = await second.call("prompts");
    return prompts.find(({ kind }) => kind === "notice");
  });
  assert.match(restored.text, /restored/i);
  assert.equal(await currentTheme(second.call), "light");

  await runConfirmed(second, "cloud.install:" + listingId);
  const address = await until("installed signed overlay", async () => {
    const { overlays } = await second.call("overlays");
    return overlays?.find(({ name }) => name === title)?.pages[0]?.url;
  });
  // Dev mode starts with the overlay server off, as a fresh install would before setup.
  await second.call("core_action", { domain: "overlays", action: "enable_server" });
  await until("overlay server", () => fetch(address).then((res) => res.ok, () => false));
  const overlay = await browser.newPage();
  await overlay.goto(address);
  assert.equal(await overlay.locator("h1").textContent(), "Be right back");
  assert.equal(await overlay.evaluate(() => getComputedStyle(document.querySelector("main")).backgroundColor), "rgb(20, 190, 70)");
  if (process.env.STREAMERZ_OBS_PROBE) {
    const probe = spawn("python3", ["-P", process.env.STREAMERZ_OBS_PROBE, address], { stdio: "inherit" });
    const [result] = await once(probe, "exit");
    assert.equal(result, 0, "OBS renders the native installed pack");
  }
  await first.call("core_action", { domain: "accounts", action: "cloud.logout" });
  await until("one signed-out device", async () => !JSON.stringify(await first.call("core_view", { domain: "accounts" })).includes("cloud.logout"));
  assert.ok(JSON.stringify(await second.call("core_view", { domain: "accounts" })).includes("cloud.logout"));
}
