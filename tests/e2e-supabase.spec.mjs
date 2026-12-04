// Real browser E2E test against official local Supabase CLI (Postgres 17 + GoTrue + Mailpit + PostgREST).
// Zero mocked auth or API routes: uses real email OTP captured from Mailpit!
import { test, expect } from "@playwright/test";
import { resolveSupabaseEnv } from "../dev/supabase-env.mjs";
import { clearMailpit, waitForOtpCode } from "./mailpit.mjs";

const resolved = resolveSupabaseEnv({ preferLocal: true });

test("real browser Account Hub & Studio cloud flow via local Supabase + Mailpit OTP", async ({ page }) => {
  expect(resolved.source, "Start local Supabase with `npm run db:start` first").toBe("local-supabase");
  const mailpitUrl = resolved.mailpitUrl;

  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });

  await clearMailpit(mailpitUrl);
  await page.goto("/account/");

  await page.getByLabel("Invited email").fill("alice@streamerz.local");
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByLabel("Verification code")).toBeVisible();

  // Fetch the REAL 6-digit OTP code from Mailpit.
  const otp = await waitForOtpCode(mailpitUrl, "alice@streamerz.local");
  await page.getByLabel("Verification code").fill(otp);
  await page.getByRole("button", { name: "Verify" }).click();

  await expect(page.locator("#identity")).toHaveText("alice@streamerz.local");
  await expect(page.locator("#handle-pill")).toHaveText("@alice_fx");

  // Save a real backup snapshot in PostgreSQL 17, reload to verify persistence, then delete it.
  await page.getByRole("button", { name: "Sample" }).click();
  await expect(page.locator("#backups-list")).toContainText("Sample portable snapshot");
  await page.reload();
  await expect(page.locator("#backups-list")).toContainText("Sample portable snapshot");

  await page.getByRole("button", { name: "Delete Sample portable snapshot" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Confirm" }).click();
  await expect(dialog).toBeHidden();

  // Channels tab stays safely disabled until real OAuth ships.
  await page.locator('#hub-tabs button[data-tab="connections"]').click();
  await expect(page.locator("#connections-grid button", { hasText: "Coming soon" }).first()).toBeDisabled();

  // Studio cloud save against real Postgres.
  await page.goto("/studio/");
  await expect(page.locator("#st-save-cloud")).toBeVisible();
  await page.locator("#st-save-cloud").click();
  await expect(page.locator("#studio-status")).toContainText("Saved to account.");

  // Sign out cleanly.
  await page.goto("/account/");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Send code" })).toBeVisible();

  expect(errors).toEqual([]);
});
