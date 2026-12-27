// Real browser E2E test against official local Supabase CLI (Postgres 17 + GoTrue + Mailpit + PostgREST).
// Zero mocked auth or API routes: uses real email OTP captured from Mailpit!
import { test, expect } from "@playwright/test";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { createServer } from "node:http";
import { resolveSupabaseEnv } from "../dev/supabase-env.mjs";
import { clearMailpit, waitForOtpCode } from "./mailpit.mjs";

const resolved = resolveSupabaseEnv({ preferLocal: true });

test("real browser account flow via local Supabase + Mailpit OTP", async ({ page }) => {
  expect(resolved.source, "Start local Supabase with `npm run db:start` first").toBe("local-supabase");
  const mailpitUrl = resolved.mailpitUrl;

  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });

  await clearMailpit(mailpitUrl);
  await page.goto("/dev/");
  await expect(page.getByRole("link", { name: "Open Mailpit" })).toBeVisible();
  await expect(page.getByLabel("Invited email")).toBeVisible();
  await page.getByRole("button", { name: "alice@streamerz.local" }).click();
  await expect(page.getByLabel("Invited email")).toHaveValue("alice@streamerz.local");
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByLabel("Verification code")).toBeVisible();

  // Fetch the REAL 6-digit OTP code from Mailpit.
  const otp = await waitForOtpCode(mailpitUrl, "alice@streamerz.local");
  await page.getByLabel("Verification code").fill(otp);
  await page.getByRole("button", { name: "Verify" }).click();

  await expect(page.locator("#identity")).toHaveText("alice@streamerz.local");
  await expect(page.locator("#handle-pill")).toHaveText("@alice_fx");

  // A backup from the desktop and an overlay saved long ago, stored for real through the same API.
  const design = randomUUID();
  await page.evaluate(async (id) => {
    // The sign-in leaves a "-code-verifier" beside the session, and browsers don't promise an order.
    const key = Object.keys(localStorage).find((key) => key.startsWith("streamerz-pilot-") && !key.endsWith("-code-verifier"));
    const session = JSON.parse(localStorage.getItem(key));
    const send = async (method, path, body) => {
      const answer = await fetch(path, { method, headers: { Authorization: "Bearer " + session.access_token, "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!answer.ok) throw new Error(path + " " + answer.status);
    };
    await send("POST", "/api/backups", { label: "Browser backup", desktop_version: "v1.16.0", payload: { actions: [{ name: "Raid" }], commands: [], timers: [] } });
    await send("PUT", "/api/designs/" + id, { template_kind: "clock", title: "Browser clock", config: {} });
  }, design);
  await page.reload();
  const dialog = page.getByRole("dialog");
  for (const [list, name] of [["#backups-list", "Browser backup"], ["#library-list", "Browser clock"]]) {
    await expect(page.locator(list)).toContainText(name);
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download: " + name }).first().click()]);
    expect(file.suggestedFilename()).toMatch(/^browser-(backup\.json|clock\.streamerz)$/);
    await page.getByRole("button", { name: "Delete: " + name }).first().click();
    await dialog.getByRole("button", { name: "Delete" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator(list)).not.toContainText(name);
  }

  // Sign out cleanly.
  await page.locator("#signout").click();
  await expect(page.getByRole("button", { name: "Send code" })).toBeVisible();

  expect(errors).toEqual([]);
});

for (const width of [375, 1280]) {
  test(`browser approves a Streamerz device with real OTP at ${width}px`, async ({ page, request }) => {
    expect(resolved.source, "Start local Supabase with npm run db:start first").toBe("local-supabase");
    await page.setViewportSize({ width, height: 800 });
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });
    const loopback = createServer((req, res) => {
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("Returned to Streamerz");
    });
    await new Promise((resolve) => loopback.listen(0, "127.0.0.1", resolve));
    const redirectUri = `http://127.0.0.1:${loopback.address().port}/callback`;
    const state = randomBytes(32).toString("base64url");
    const verifier = randomBytes(32).toString("base64url");
    const base = "/api/v1/desktop";
    const email = `pair-${randomBytes(10).toString("hex")}@streamerz.local`;
    const adminUrl = resolved.env.SUPABASE_URL + "/auth/v1/admin/users";
    const adminHeaders = { apikey: resolved.secretKey };
    let accessToken;
    let userId;
    try {
      // Fresh invited users keep this suite independent of GoTrue's resend cooldown.
      const user = await request.post(adminUrl, {
        headers: adminHeaders, data: { email, email_confirm: true },
      });
      expect(user.ok()).toBe(true);
      userId = (await user.json()).id;
      expect(userId).toBeTruthy();
      const start = await request.post(base + "/pair/start", {
        data: {
          device_name: "Playwright Linux",
          platform: "linux",
          app_version: "1.11.0",
          redirect_uri: redirectUri,
          state,
          code_challenge: createHash("sha256").update(verifier).digest("base64url"),
        },
      });
      expect(start.status()).toBe(201);
      const { authorization_url, verification_phrase } = await start.json();
      await clearMailpit(resolved.mailpitUrl);
      await page.goto(authorization_url);
      const portuguese = width === 375;
      if (portuguese) {
        await page.getByRole("button", { name: "Language" }).click();
        await page.getByRole("button", { name: "Português (Brasil)" }).click();
        await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
        await expect(page).toHaveURL(/\/account\/\?pair=/);
      }
      const codeLabel = portuguese ? "Código de verificação" : "Verification code";
      await page.getByLabel(portuguese ? "E-mail do convite" : "Invited email").fill(email);
      await page.getByRole("button", { name: portuguese ? "Enviar código" : "Send code" }).click();
      await expect(page.getByLabel(codeLabel)).toBeVisible();
      await page.getByLabel(codeLabel).fill(await waitForOtpCode(resolved.mailpitUrl, email));
      await page.getByRole("button", { name: portuguese ? "Verificar" : "Verify" }).click();
      await expect(page.getByRole("heading", { name: portuguese ? "Conectar o Streamerz" : "Connect Streamerz" })).toBeVisible();
      await expect(page.locator("#desktop-approval-account")).toHaveText(email);
      await expect(page.locator("#desktop-approval-device")).toContainText("Playwright Linux");
      await expect(page.locator("#desktop-approval-phrase")).toHaveText(verification_phrase);
      await expect(page.getByRole("button", { name: portuguese ? "Sair" : "Sign out" })).toBeVisible();
      await page.getByRole("button", { name: portuguese ? "Aprovar dispositivo" : "Approve device" }).click();
      await expect(page.getByText("Returned to Streamerz")).toBeVisible();

      const callback = new URL(page.url());
      expect(callback.origin + callback.pathname).toBe(redirectUri);
      expect(callback.searchParams.get("state")).toBe(state);
      const token = await request.post(base + "/token", {
        data: {
          grant_type: "authorization_code",
          code: callback.searchParams.get("code"),
          code_verifier: verifier,
          redirect_uri: redirectUri,
        },
      });
      expect(token.ok()).toBe(true);
      accessToken = (await token.json()).access_token;
      await page.goto("/account/");
      await expect(page.locator("#devices-list")).toContainText("Playwright Linux");
      expect(errors).toEqual([]);
    } finally {
      if (accessToken) await request.delete(base + "/session", { headers: { Authorization: "Bearer " + accessToken } });
      if (userId) await request.delete(adminUrl + "/" + userId, { headers: adminHeaders });
      loopback.closeAllConnections();
      await new Promise((resolve) => loopback.close(resolve));
    }
  });
}
