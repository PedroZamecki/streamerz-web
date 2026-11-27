import { test, expect } from "@playwright/test";

for (const width of [375, 1280]) {
  test(
    "public site and guides work at " + width + "px",
    async ({ page, request }) => {
      await page.setViewportSize({ width, height: 900 });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1 })).toContainText(
        "Stream automation",
      );
      await expect(
        page.getByRole("link", { name: "Download Streamerz" }),
      ).toHaveAttribute("href", /releases\/latest$/);
      await expect(page.locator(".screen img")).toBeVisible();
      expect(
        await page
          .locator(".screen img")
          .evaluate((img) => img.complete && img.naturalWidth > 0),
      ).toBeTruthy();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.getByRole("link", { name: "Setup guide" }).click();
      await expect(
        page.getByRole("link", { name: "Windows executable" }),
      ).toHaveAttribute("href", /Streamerz-windows-x86_64\.exe$/);
      await page.getByRole("link", { name: "Try a clock overlay" }).click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        "Add a clock overlay",
      );
      await page.getByRole("link", { name: "All guides" }).click();
      await page.getByRole("link", { name: "Build an automation" }).click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        "Build an automation",
      );
      await page.getByRole("link", { name: "Private beta" }).click();
      await expect(page.getByRole("status")).toContainText("closed");
      await expect(
        page.getByRole("button", { name: "Send sign-in code" }),
      ).toBeHidden();
      expect((await request.get("/healthz")).status()).toBe(200);
      const markdown = await request.get("/guides/automation.md");
      expect(markdown.headers()["content-type"]).toContain("text/markdown");
      expect(await markdown.text()).toContain("# Build an automation");
      const missing = await request.get("/missing-page");
      expect(missing.status()).toBe(404);
      expect(await missing.text()).toContain("Page not found");
      expect(errors).toEqual([]);
    },
  );
}

const authOrigin = "https://pilot-fixture.supabase.invalid";
async function enableFixture(page) {
  await page.route("**/api/pilot", (route) =>
    route.fulfill({
      json: {
        enabled: true,
        contact: "maintainer@example.org",
        url: authOrigin,
        key: "sb_publishable_fixture",
      },
    }),
  );
}

test("invited tester requests, reloads and withdraws using email code", async ({
  page,
}) => {
  await enableFixture(page);
  const user = {
    id: "a0000000-0000-4000-8000-000000000001",
    email: "tester@example.org",
    role: "authenticated",
    aud: "authenticated",
    app_metadata: {},
    user_metadata: {},
  };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const payload = (part) =>
    Buffer.from(JSON.stringify(part)).toString("base64url");
  const token = [
    payload({ alg: "HS256" }),
    payload({ exp, sub: user.id, role: user.role }),
    "Zml4dHVyZQ",
  ].join(".");
  const authCalls = [];
  await page.route(authOrigin + "/auth/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    authCalls.push(path);
    if (path.endsWith("/otp")) {
      expect(route.request().postDataJSON().create_user).toBe(false);
      await route.fulfill({ json: {} });
    } else if (path.endsWith("/verify")) {
      expect(route.request().postDataJSON()).toMatchObject({
        email: user.email,
        token: "123456",
      });
      await route.fulfill({
        json: {
          user,
          access_token: token,
          refresh_token: "fixture",
          token_type: "bearer",
          expires_in: 3600,
        },
      });
    } else if (path.endsWith("/logout")) {
      await route.fulfill({ status: 204 });
    } else if (path.endsWith("/user")) {
      await route.fulfill({ json: user });
    } else {
      await route.abort();
    }
  });
  let interested = false;
  await page.route("**/api/backup-interest", async (route) => {
    expect(route.request().headers().authorization).toBe("Bearer " + token);
    if (route.request().method() === "PUT") interested = true;
    if (route.request().method() === "DELETE") interested = false;
    await route.fulfill({ json: { interested } });
  });
  await page.goto("/pilot/");
  await page.getByLabel("Invited email address").fill(user.email);
  await page.getByRole("button", { name: "Send sign-in code" }).click();
  await page.getByLabel("Code from your email").fill("123456");
  await page.getByRole("button", { name: "Verify code" }).click();
  await page.getByRole("button", { name: "Request cloud backups" }).click();
  await expect(page.getByRole("status")).toContainText("recorded");
  await page.reload();
  await page.getByRole("button", { name: "Withdraw request" }).click();
  await expect(
    page.getByRole("button", { name: "Request cloud backups" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Sign out of this browser" }).click();
  await expect(
    page.getByRole("button", { name: "Send sign-in code" }),
  ).toBeVisible();
  expect(interested).toBe(false);
  expect(authCalls).toContain("/auth/v1/logout");
});

test("Google sign-in starts PKCE with the configured callback", async ({
  page,
  baseURL,
}) => {
  await enableFixture(page);
  await page.route(authOrigin + "/auth/v1/authorize**", (route) =>
    route.fulfill({ body: "Fixture consent screen" }),
  );
  await page.goto("/pilot/");
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await page.waitForURL(
    (url) => url.origin === authOrigin && url.pathname === "/auth/v1/authorize",
  );
  const location = new URL(page.url());
  expect(location.origin + location.pathname).toBe(
    authOrigin + "/auth/v1/authorize",
  );
  expect(location.searchParams.get("provider")).toBe("google");
  expect(location.searchParams.get("redirect_to")).toBe(baseURL + "/pilot/");
  expect(
    location.searchParams.get("code_challenge_method")?.toLowerCase(),
  ).toBe("s256");
});
