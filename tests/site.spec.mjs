import { test, expect } from "@playwright/test";
import { unzipSync, strFromU8 } from "fflate";
import { readFile } from "node:fs/promises";
import { BUILTIN_OVERLAYS } from "../src/lib/catalog.js";
import { localizedRoutes } from "../src/lib/i18n.js";
import { FONT_FILES } from "../src/lib/templates.js";

test.describe("theme without JavaScript", () => {
  test.use({ javaScriptEnabled: false, colorScheme: "light" });

  test("follows the OS and leaves manual controls disabled", async ({ page }) => {
    await page.goto("/");
    const trigger = page.getByRole("button", { name: "Color theme, System" });
    await expect(trigger).toBeDisabled();
    await expect(trigger.locator(".theme-glyph-system")).toBeVisible();
    await expect(page.locator(".brand .logo-light:visible")).toHaveCount(2);
    await expect(page.locator("#theme-menu")).toBeHidden();
  });
});

for (const width of [375, 1280]) {
  test("production CSS preserves component styles at " + width + "px", async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const [theme, ink] of [["light", "rgb(250, 250, 250)"], ["dark", "rgb(24, 24, 27)"]]) {
      await page.emulateMedia({ colorScheme: theme });
      for (const route of ["/studio/", "/marketplace/"]) {
        await page.goto(route);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await expect(page.locator(`.brand .logo-${theme}:visible`)).toHaveCount(2);
        await expect(page.locator(".brand img:visible")).toHaveCount(2);
        await expect(page.locator("#theme-trigger .theme-glyph-system")).toBeVisible();
        const action = route === "/studio/"
          ? page.locator("#st-export")
          : page.getByRole("link", { name: "Build in Studio" });
        await expect(action).toHaveCSS("color", ink);
        await expect(action).toHaveCSS("font-weight", "500");
      }
    }
  });

  test("public site, official logo, theme popover, Studio, Marketplace & guides at " + width + "px", async ({
    page,
    request,
  }) => {
    // It walks through every page, and a machine without a graphics card draws the wide ones slowly.
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 900 });
    const systemTheme = width === 375 ? "light" : "dark";
    await page.emulateMedia({ colorScheme: systemTheme });
    const errors = [];
    page.on("pageerror", (e) => errors.push(`${page.url()} :: ${e.message}`));
    const consoleErrors = [];
    page.on("console", (m) => {
      if (m.type() === "error") consoleErrors.push(`${page.url()} :: ${m.text()}`);
    });

    await page.goto("/");

    // Official favicon, SEO metadata, and system theme default
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", "/images/streamerz.svg");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://streamerz.app/");
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", /\/images\/og-card\.png$/);
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");
    expect(await page.locator('script[type="application/ld+json"]').textContent()).toContain('"SoftwareApplication"');
    await expect(page.locator("html")).toHaveAttribute("data-theme", systemTheme);
    await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute("content", "light dark");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Automate your stream.");

    // Theme follows the system, persists overrides, and stays centered under its button.
    const trigger = page.locator("#theme-trigger");
    const menu = page.locator("#theme-menu");
    async function expectThemeIcon(mode, label) {
      await expect(trigger).toHaveAccessibleName(`Color theme, ${label}`);
      await expect(trigger.locator("svg:visible")).toHaveCount(1);
      const icon = trigger.locator(`.theme-glyph-${mode}`);
      await expect(icon).toBeVisible();
      const button = await trigger.boundingBox();
      const glyph = await icon.boundingBox();
      for (const [axis, length] of [["x", "width"], ["y", "height"]]) {
        const offset = glyph[axis] + glyph[length] / 2 - button[axis] - button[length] / 2;
        expect(Math.abs(offset)).toBeLessThan(0.5);
      }
    }

    await expectThemeIcon("system", systemTheme === "dark" ? "System (Dark)" : "System (Light)");
    await trigger.focus();
    await trigger.press("Enter");
    await expect(menu).toBeVisible();
    const anchor = await trigger.boundingBox();
    const panel = await menu.boundingBox();
    const header = await page.locator(".site-header").boundingBox();
    expect(Math.abs(panel.x + panel.width / 2 - anchor.x - anchor.width / 2)).toBeLessThanOrEqual(2);
    expect(panel.y).toBeGreaterThanOrEqual(header.y + header.height + 4);
    expect(panel.x).toBeGreaterThanOrEqual(8);
    expect(panel.x + panel.width).toBeLessThanOrEqual(width - 8);
    await expect(trigger).not.toHaveAttribute("title", /./);
    const system = menu.getByRole("button", { name: "System" });
    const light = menu.getByRole("button", { name: "Light" });
    const dark = menu.getByRole("button", { name: "Dark" });
    await expect(system).toHaveAttribute("aria-pressed", "true");

    const iconRail = (await system.locator("svg").boundingBox()).x;
    for (const row of [light, dark]) {
      expect((await row.locator("svg").boundingBox()).x).toBe(iconRail);
    }
    const selectedStyle = await system.evaluate((row) => {
      const { color, backgroundColor } = getComputedStyle(row);
      return { color, backgroundColor };
    });
    await system.hover();
    await expect(system).toHaveCSS("color", selectedStyle.color);
    await expect(system).toHaveCSS("background-color", selectedStyle.backgroundColor);

    const neighbor = page.getByRole("link", { name: "Account", exact: true });
    const ring = await trigger.evaluate((button) => {
      const { outlineWidth, outlineOffset } = getComputedStyle(button);
      return parseFloat(outlineWidth) + parseFloat(outlineOffset);
    });
    expect(anchor.x + anchor.width + ring).toBeLessThan((await neighbor.boundingBox()).x);

    for (const row of [system, light, dark, neighbor]) {
      await page.keyboard.press("Tab");
      await expect(row).toBeFocused();
    }
    await expect(menu).toBeHidden();

    await trigger.press("Enter");
    await page.keyboard.press("Shift+Tab");
    await expect(menu).toBeHidden();
    await expect(trigger).not.toBeFocused();

    await trigger.press("Enter");
    await light.press("Enter");
    await expect(menu).toBeHidden();
    await expect(trigger).toBeFocused();
    await expectThemeIcon("light", "Light");
    await page.emulateMedia({ colorScheme: "dark" });
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expectThemeIcon("light", "Light");
    await trigger.click();
    await page.locator('[data-theme-choice="dark"]').click();
    await expectThemeIcon("dark", "Dark");
    await trigger.click();
    await page.locator('[data-theme-choice="system"]').click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expectThemeIcon("system", "System (Dark)");
    await page.emulateMedia({ colorScheme: "light", forcedColors: "active" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(page.locator(".site-header")).toHaveCSS("backdrop-filter", "none");
    await expectThemeIcon("system", "System (Light)");
    await page.emulateMedia({ forcedColors: "none" });

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    // Overlay Studio: switch templates, inspect JSON, export valid .streamerz zip
    await page.goto("/studio/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Overlay Studio");
    const selectTemplate = (kind) => page.locator(`#template-tabs button[data-kind="${kind}"]`).click();
    await page.getByLabel("Name", { exact: true }).fill("My stream clock");
    await selectTemplate("goal");
    await expect(page.locator("#stage-render")).toHaveClass("ov ov-goal");
    await page.locator('[data-style-name="comic"]').click();
    await selectTemplate("starting-soon");
    await selectTemplate("clock");
    await expect(page.getByLabel("Name", { exact: true })).toHaveValue("My stream clock");
    await page.goto("/studio/?template=goal");
    await expect(page.locator("#stage-render")).toHaveAttribute("data-style", "comic");
    await page.locator("#open-manifest").click();
    await expect(page.locator("#manifest-dialog")).toHaveAttribute("open", "");
    await expect(page.locator("#manifest-preview")).toContainText('"format": 1');
    await page.locator('#manifest-dialog button[aria-label="Close"]').click();

    const downloadPromise = page.waitForEvent("download");
    await page.locator("#st-export").click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.streamerz$/);
    const files = unzipSync(new Uint8Array(await readFile(await download.path())));
    expect(Object.keys(files).sort()).toEqual([
      "actions.json",
      ...["index.html", "overlay.css", "overlay.js", ...FONT_FILES].map((name) => "files/" + name).sort(),
      "template.json",
    ]);
    expect(JSON.parse(strFromU8(files["template.json"])).format).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    // Marketplace: every official overlay searchable & inspectable
    await page.goto("/marketplace/");
    await expect(page.locator("[data-official-card]")).toHaveCount(BUILTIN_OVERLAYS.length);
    await expect(page.locator("#community-section")).toBeHidden();
    await expect(page.locator("#mk-source")).toBeHidden();
    await page.locator("#mk-search").fill("not-an-overlay-12345");
    await expect(page.locator("#official-section")).toBeHidden();
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(page.locator("[data-official-card]:visible")).toHaveCount(BUILTIN_OVERLAYS.length);
    await page.locator("#mk-search").fill("subathon");
    await expect(page.locator("[data-official-card]:visible")).toHaveCount(1);
    await page.locator('[data-inspect-official="subathon"]').click();
    await expect(page.locator("#pack-dialog")).toHaveAttribute("open", "");
    await expect(page.locator("#pack-dialog-title")).toHaveText("Subathon");
    await page.locator('#pack-dialog button[aria-label="Close"]').click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    await page.route("**/api/marketplace", (route) => route.fulfill({
      json: {
        communityEnabled: true,
        listings: [{
          id: "50000000-0000-4000-8000-000000000001",
          template_kind: "clock",
          title: "Creator clock",
          summary: "A clock for your stream.",
          category: "clocks",
          creator_handle: "studio_labs",
          version: 1,
          price_cents: 0,
          currency: "USD",
        }],
      },
    }));
    await page.reload();
    await page.getByLabel("Filter by source").selectOption("community");
    await expect(page.locator("#official-section")).toBeHidden();
    await page.getByRole("button", { name: "Details for Creator clock" }).click();
    await expect(page.locator("#pack-dialog-title")).toHaveText("Creator clock");
    await expect(page.getByRole("button", { name: "Download free" })).toBeVisible();
    await page.locator('#pack-dialog button[aria-label="Close"]').click();

    // Guides & versioned Markdown
    await page.goto("/guides/install/");
    await expect(page.getByRole("link", { name: "Windows executable" })).toHaveAttribute(
      "href",
      /Streamerz-windows-x86_64\.exe$/,
    );
    await page.getByRole("link", { name: "Try a clock overlay" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Add a clock overlay");
    await page.goto("/guides/");
    await page.getByRole("main").getByRole("link", { name: "Automations" }).click();
    await expect(page).toHaveURL(/\/guides\/automation\/$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Build an automation");
    await expect(page.getByRole("link", { name: "Edit on GitHub" })).toHaveAttribute(
      "href", /^https:\/\/github\.com\/PedroZamecki\/streamerz\/blob\/v\d+\.\d+\.\d+\/docs\/AUTOMATION\.md$/);
    await page.goto("/guides/reference/");
    await page.getByRole("link", { name: "Twitch / Chat" }).first().click();
    await expect(page).toHaveURL(/\/guides\/reference\/(triggers|subactions)\/twitch-chat\/$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Twitch / Chat");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    // Closed account page hides sign-in controls cleanly
    await page.goto("/pilot/");
    await expect(page.locator("#notice")).toContainText("closed");
    await expect(page.getByRole("button", { name: "Send code" })).toBeHidden();

    // Legal & discovery endpoints
    expect((await request.get("/dev/")).status()).toBe(404);
    await page.goto("/terms/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Terms of use");
    const sitemap = await request.get("/sitemap.xml");
    expect(sitemap.status()).toBe(200);
    expect(await sitemap.text()).toContain("<urlset");
    const robots = await request.get("/robots.txt");
    expect(robots.status()).toBe(200);
    expect(await robots.text()).toContain("Sitemap:");

    expect((await request.get("/healthz")).status()).toBe(200);
    expect(await sitemap.text()).toContain("/guides/reference/");
    const missing = await request.get("/missing-page");
    expect(missing.status()).toBe(404);
    expect(await missing.text()).toContain("Page not found");

    expect(errors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
}

for (const [platform, architecture, bitness, userAgent, download] of [
  ["Windows", "x86", "64", "Windows", "Streamerz-windows-x86_64.exe"],
  ["Linux", "x86", "64", "Linux", "Streamerz-linux-x86_64.AppImage"],
  ["Windows", "", "64", "Windows NT 10.0; Win64; x64", "Streamerz-windows-x86_64.exe"],
  ["Linux", "arm", "64", "Linux x86_64", null],
  ["Linux", "x86", "32", "Linux x86_64", null],
  ["macOS", "arm", "64", "Macintosh", null],
  ["Android", "arm", "64", "Linux; Android", null],
  ["", "", "", "Unknown browser", null],
]) {
  test(`download recommendation for ${platform || "unknown"} ${architecture || "masked"} ${bitness}`, async ({ page }) => {
    await page.addInitScript(({ platform, architecture, bitness, userAgent }) => {
      Object.defineProperty(navigator, "userAgent", { get: () => userAgent });
      Object.defineProperty(navigator, "userAgentData", {
        get: () => ({ platform, getHighEntropyValues: async () => ({ architecture, bitness }) }),
      });
    }, { platform, architecture, bitness, userAgent });
    await page.goto("/");
    const link = page.locator("main [data-download]").first();
    if (download) {
      await expect(link).toHaveAttribute("href", `https://github.com/PedroZamecki/streamerz/releases/latest/download/${download}`);
      await expect(link).toHaveAccessibleName(`Download for ${platform}`);
      await page.goto("/guides/install/");
      await expect(page.locator(`[data-install-platform="${platform.toLowerCase()}"]`)).toHaveClass(/btn-primary/);
    } else {
      await expect(link).toHaveAttribute("href", "/guides/install/");
    }
  });
}

const authOrigin = "https://pilot-fixture.supabase.invalid";
async function enableFixture(page, options = {}) {
  await page.route("**/api/pilot", (route) =>
    route.fulfill({
      json: {
        enabled: true,
        contact: "maintainer@example.org",
        url: authOrigin,
        key: "sb_publishable_fixture",
        ...options,
      },
    }),
  );
}

for (const width of [375, 1280]) {
  test("Account Hub email OTP, backups, channels, devices, reload, withdraw, and sign-out at " + width + "px", async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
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
    const payload = (part) => Buffer.from(JSON.stringify(part)).toString("base64url");
    const token = [payload({ alg: "HS256" }), payload({ exp, sub: user.id, role: user.role }), "Zml4dHVyZQ"].join(".");
    const authCalls = [];

    await page.route(authOrigin + "/auth/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      authCalls.push(path);
      if (path.endsWith("/otp")) {
        expect(route.request().postDataJSON().create_user).toBe(false);
        await route.fulfill({ json: {} });
      } else if (path.endsWith("/verify")) {
        await route.fulfill({
          json: { user, access_token: token, refresh_token: "fixture", token_type: "bearer", expires_in: 3600 },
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
    let profile = { user_id: user.id, handle: null, display_name: "", bio: "", creator_enabled: false };
    const backups = [];
    let deleteAttempts = 0;
    const connections = [];
    const devices = [];

    await page.route("**/api/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      const method = route.request().method();
      if (path === "/api/pilot" || path === "/api/releases/latest") return route.fallback();
      expect(route.request().headers().authorization).toBe("Bearer " + token);

      if (path === "/api/backup-interest") {
        if (method === "PUT") interested = true;
        if (method === "DELETE") interested = false;
        return route.fulfill({ json: { interested } });
      }
      if (path === "/api/profile") {
        if (method === "PUT") profile = { ...profile, ...route.request().postDataJSON() };
        return route.fulfill({ json: { profile } });
      }
      if (path.startsWith("/api/backups/") && method === "DELETE") {
        if (++deleteAttempts === 1) return route.fulfill({ status: 503, json: {} });
        backups.length = 0;
        return route.fulfill({ json: {} });
      }
      if (path === "/api/backups") {
        if (method === "POST") {
          const body = route.request().postDataJSON();
          backups.push({
            id: "30000000-0000-4000-8000-000000000001",
            label: body.label,
            desktop_version: body.desktop_version,
            size_bytes: 512,
            checksum_sha256: "a".repeat(64),
            summary: { actions: 2, commands: 2 },
            payload: body.payload,
          });
          return route.fulfill({ status: 201, json: { id: "30000000-0000-4000-8000-000000000001" } });
        }
        return route.fulfill({ json: { backups, maxSnapshots: 5 } });
      }
      if (path === "/api/connections") return route.fulfill({ json: { connections } });
      if (path === "/api/devices") return route.fulfill({ json: { devices } });
      if (path === "/api/devices/pair") {
        const b = route.request().postDataJSON();
        devices.push({
          id: "40000000-0000-4000-8000-000000000001",
          device_name: b.device_name,
          platform: b.platform,
          app_version: b.app_version,
          pairing_fingerprint: "sz_fixture_1234",
          revoked_at: null,
        });
        return route.fulfill({ status: 201, json: { id: "40000000-0000-4000-8000-000000000001", pairing_fingerprint: "sz_fixture_1234" } });
      }
      if (path === "/api/designs") return route.fulfill({ json: { designs: [] } });
      if (path === "/api/entitlements") return route.fulfill({ json: { published: [], unlocked: [] } });
      return route.fulfill({ json: {} });
    });

    await page.goto("/pilot/");
    await page.getByLabel("Invited email").fill(user.email);
    await page.getByRole("button", { name: "Send code" }).click();
    await page.getByLabel("Verification code").fill("123456");
    await page.getByRole("button", { name: "Verify" }).click();

    await page.getByRole("button", { name: "Request cloud backups" }).click();
    await expect(page.locator("#notice")).toContainText("recorded");

    await expect(page.getByLabel("JSON file")).toHaveAttribute("required", "");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole("button", { name: "Sample" }).click();
    await expect(page.locator("#backups-list")).toContainText("Sample portable snapshot");
    await page.getByRole("button", { name: "Delete Sample portable snapshot" }).click();
    const confirmation = page.getByRole("dialog");
    await expect(confirmation).toBeVisible();
    expect(deleteAttempts).toBe(0);
    await confirmation.getByRole("button", { name: "Confirm" }).click();
    await expect(confirmation.getByRole("status")).toContainText("Try again");
    await confirmation.getByRole("button", { name: "Confirm" }).click();
    await expect(confirmation).toBeHidden();
    await expect(page.locator("#backups-list")).toContainText("No snapshots yet.");

    await page.locator('#hub-tabs button[data-tab="connections"]').click();
    await expect(page.locator("#connections-grid")).toContainText("Kick");
    await expect(page.locator("#connections-grid button", { hasText: "Coming soon" }).first()).toBeDisabled();

    await page.locator('#hub-tabs button[data-tab="devices"]').click();
    await page.getByLabel("Computer name").fill("Arch Studio Box");
    await page.getByRole("button", { name: "Pair device" }).click();
    await expect(page.locator("#devices-list")).toContainText("Arch Studio Box");

    await page.reload();
    await page.getByRole("button", { name: "Withdraw backup vote" }).click();
    await expect(page.getByRole("button", { name: "Request cloud backups" })).toBeVisible();
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByRole("button", { name: "Send code" })).toBeVisible();
    expect(interested).toBe(false);
    expect(authCalls).toContain("/auth/v1/logout");
    expect(errors).toEqual([
      "Failed to load resource: the server responded with a status of 503 (Service Unavailable)",
    ]);
  });
}

for (const width of [375, 1280]) {
  test("the header shows the signed-in account's Google picture or initial at " + width + "px", async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    const picture = "https://lh3.googleusercontent.com/a/fixture=s96-c";
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");
    await page.route(picture, (route) => route.fulfill({ contentType: "image/png", body: png }));
    const session = (user) => JSON.stringify({ access_token: "fixture", refresh_token: "fixture", user });
    await page.addInitScript(([key, value]) => {
      if (!sessionStorage.getItem("fixture-seeded")) {
        localStorage.setItem(key, value);
        sessionStorage.setItem("fixture-seeded", "1");
      }
    }, ["streamerz-pilot-fixture", session({
      id: "a0000000-0000-4000-8000-000000000002",
      email: "maria@example.org",
      identities: [{ provider: "google", identity_data: { picture } }],
    })]);

    await page.goto("/guides/");
    const account = page.locator("header .account-link");
    await expect(account).toHaveAccessibleName("Account");
    await expect(account.locator(".account-badge img")).toBeVisible();
    await expect(account.locator("> svg")).toBeHidden();
    const gap = await page.evaluate(() => {
      const install = document.querySelector(".header-actions > .btn-primary");
      const link = document.querySelector(".account-link");
      return getComputedStyle(install).display === "none" ? null
        : install.getBoundingClientRect().left - link.getBoundingClientRect().right;
    });
    if (width === 1280) expect(gap).toBeGreaterThanOrEqual(10);

    await page.evaluate((value) => localStorage.setItem("streamerz-pilot-fixture", value), session({
      id: "a0000000-0000-4000-8000-000000000003",
      email: "joao@example.org",
      identities: [{ provider: "email", identity_data: {} }],
    }));
    await page.reload();
    await expect(account.locator(".account-badge")).toHaveText("J");
    await expect(account.locator(".account-badge img")).toBeHidden();

    await page.evaluate(() => localStorage.removeItem("streamerz-pilot-fixture"));
    await page.reload();
    await expect(account.locator("> svg")).toBeVisible();
    await expect(account.locator(".account-badge")).toBeHidden();
    expect(errors).toEqual([]);
  });
}

test("Google sign-in starts PKCE with the configured callback", async ({ page, baseURL }) => {
  await enableFixture(page, { googleEnabled: true });
  await page.route(authOrigin + "/auth/v1/authorize**", (route) =>
    route.fulfill({ body: "Fixture consent screen" }),
  );
  await page.goto("/pilot/");
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await page.waitForURL((url) => url.origin === authOrigin && url.pathname === "/auth/v1/authorize");
  const location = new URL(page.url());
  expect(location.searchParams.get("provider")).toBe("google");
  expect(location.searchParams.get("redirect_to")).toBe(baseURL + "/pilot/");
  expect(location.searchParams.get("code_challenge_method")?.toLowerCase()).toBe("s256");
});

for (const width of [375, 1280]) {
  test(`release labels and Brazilian Portuguese at the same URLs at ${width}px`, async ({ browser }) => {
    const context = await browser.newContext({
      locale: "pt-BR",
      colorScheme: "dark",
      reducedMotion: "reduce",
      viewport: { width, height: 900 },
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await page.route("**/api/releases/latest", (route) => route.fulfill({ json: { tag: "v1.12.3" } }));
    // Newer English docs exist upstream; the Portuguese page keeps its untranslated note.
    await page.route("https://raw.githubusercontent.com/**", (route) => route.fulfill({ body: "# Live\n" }));
    const path = () => new URL(page.url()).pathname + new URL(page.url()).search + new URL(page.url()).hash;

    await page.goto("/404.html");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Página não encontrada");
    await expect(page.getByRole("button", { name: "Idioma" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Início" })).toHaveAttribute("href", "/");

    // The browser's language picks Portuguese with no prefix in the URL.
    await page.goto("/");
    expect(path()).toBe("/");
    await expect(page.locator("footer [data-release-version]")).toContainText("v1.12.3");
    await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Automatize sua live.");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://streamerz.app/pt-br/");
    await expect(page.locator('link[hreflang="en"]')).toHaveAttribute("href", "https://streamerz.app/");

    await expect(page.locator("#theme-trigger .theme-glyph-system")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    const account = page.getByRole("link", { name: "Conta", exact: true });
    await expect(account).toHaveAttribute("href", "/account/");
    expect((await account.boundingBox()).x).toBeGreaterThan((await page.getByRole("button", { name: "Idioma" }).boundingBox()).x);
    if (width === 1280) {
      const install = page.locator("header").getByRole("link", { name: "Instalar" });
      await expect(install).toHaveClass(/btn-primary/);
      expect((await install.boundingBox()).x).toBeGreaterThan((await account.boundingBox()).x);
    }

    await page.locator("footer").getByRole("link", { name: "Marketplace" }).click();
    expect(path()).toBe("/marketplace/");
    await expect(page.getByRole("heading", { name: "Caixa de alertas" })).toBeVisible();
    await page.getByRole("link", { name: "Criar no Estúdio" }).first().click();
    expect(new URL(page.url()).pathname).toBe("/studio/");
    await expect(page.getByRole("button", { name: "Exportar .streamerz" })).toBeVisible();

    await page.goto("/guides/install/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Instalar o Streamerz v1.12.3");
    await expect(page.getByRole("link", { name: "AppImage para Linux" })).toHaveAttribute("href", /\/releases\/latest\/download\//);
    await page.goto("/guides/automation/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Criar uma automação");
    await page.goto("/guides/chat/");
    await expect(page.getByText("Este guia ainda não foi traduzido.")).toBeVisible();

    await page.goto("/account/");
    await expect(page.locator("#notice")).toContainText("A entrada em contas está indisponível");
    await expect(page.getByRole("button", { name: "Continuar com o Google" })).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    // The language menu overrides the browser and keeps the URL.
    await page.getByRole("button", { name: "Idioma" }).click();
    await expect(page.getByRole("button", { name: "Navegador" })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "English" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    expect(path()).toBe("/account/");
    await page.goto("/guides/install/?from=account#flatpak-cmd");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await page.getByRole("button", { name: "Language" }).click();
    await expect(page.getByRole("button", { name: "English" })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Browser" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
    expect(path()).toBe("/guides/install/?from=account#flatpak-cmd");

    // The address search engines list answers in Portuguese and keeps the choice.
    await page.goto("/pt-br/terms/");
    expect(path()).toBe("/pt-br/terms/");
    await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
    expect((await context.cookies()).find((cookie) => cookie.name === "streamerz-language")?.value).toBe("pt-BR");
    expect(errors).toEqual([]);
    await context.close();
  });
}

test("a guide refreshes from GitHub when a newer release is out", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/releases/latest", (route) => route.fulfill({ json: { tag: "v9.9.9" } }));
  await page.route("https://raw.githubusercontent.com/**", (route) => {
    const url = route.request().url();
    if (url.endsWith("/v9.9.9/docs/AUTOMATION.md")) {
      return route.fulfill({
        contentType: "text/plain",
        body: "# Live automation\n\nSee [chat](CHAT.md) and [the code](../src/main.rs).\n\n<script>alert(1)</script>\n",
      });
    }
    return route.fulfill({ status: 404, body: "" });
  });
  await page.goto("/guides/automation/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Live automation");
  await expect(page.locator("[data-guide-version]")).toContainText("v9.9.9");
  await expect(page.getByRole("link", { name: "chat", exact: true })).toHaveAttribute("href", "/guides/chat/");
  await expect(page.getByRole("link", { name: "the code" })).toHaveAttribute(
    "href", "https://github.com/PedroZamecki/streamerz/blob/v9.9.9/src/main.rs");
  await expect(page.locator("[data-guide-body] script")).toHaveCount(0);
  await expect(page.locator("[data-guide-body]")).toContainText("<script>alert(1)</script>");
  expect(errors).toEqual([]);
});

/** Page and console errors, gathered while a test runs. */
function troubles(page) {
  const found = [];
  page.on("pageerror", (error) => found.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") found.push(`${message.text()} ${message.location().url}`); });
  return found;
}

for (const width of [375, 1280]) {
  test(`the home page answers its chat, deck and camera at ${width}px`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width, height: 800 }, reducedMotion: "reduce" });
    const page = await context.newPage();
    const errors = troubles(page);
    await page.goto("/");
    // The particles took over the headline, which is still there for whoever reads the page another way.
    await expect(page.locator("html")).toHaveAttribute("data-live", "");
    await expect(page.locator("h1")).toHaveCSS("color", "rgba(0, 0, 0, 0)");
    await expect(page.locator("h1")).toHaveAttribute("data-held", "");

    const picture = () => page.locator("#field").screenshot({ animations: "disabled" });
    const headline = await picture();
    await page.getByRole("textbox", { name: "Say something in chat" }).fill("hello");
    await expect.poll(async () => (await picture()).equals(headline)).toBe(false);
    await page.getByRole("button", { name: "!raid" }).click();

    // A camera that is refused leaves the page as it was.
    await page.evaluate(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("no", "NotAllowedError")); });
    await page.getByRole("button", { name: "!cam" }).click();

    // Lines from every platform keep arriving in one list.
    const last = () => page.locator("#feed li").last().textContent();
    await page.locator("#feed").scrollIntoViewIfNeeded();
    const line = await last();
    await expect.poll(last).not.toBe(line);
    await expect(page.locator("#feed li")).toHaveCount(5);

    // The points build a stream, then a running one takes their place and gets an alert.
    const streams = page.locator("#streams");
    await streams.scrollIntoViewIfNeeded();
    await expect(streams.locator(".stream.sharp")).toHaveCount(1, { timeout: 20_000 });
    await expect(streams.locator(".stream").frameLocator("iframe").locator("body")).toContainText("GrumpyWaffle");

    const deck = page.locator("#sets");
    await deck.scrollIntoViewIfNeeded();
    await expect(deck.locator("[data-screen=wide] iframe")).toHaveCount(5);
    await deck.getByRole("button", { name: "Arcana" }).click();
    await expect(deck.locator('[data-screen=wide] iframe[src^="/sets/arcana/"]')).toHaveCount(5);
    await deck.getByRole("button", { name: "Break" }).click();
    await expect(deck.locator("[data-screen=wide] .camera")).toBeHidden();
    await deck.getByRole("button", { name: "Your camera" }).click();
    await expect(deck.getByRole("button", { name: "Your camera" })).toHaveAttribute("aria-pressed", "false");
    await deck.getByLabel("Your channel").fill("moss_garden");
    await expect(deck.locator("[data-screen=wide]").frameLocator('iframe[data-page="brb"]').locator("body")).toContainText("moss_garden");
    await deck.getByRole("button", { name: "Raid" }).click();
    await expect(deck.locator("[data-screen=wide]").frameLocator('iframe[data-page="alerts"]').locator("body")).toContainText("250");

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
    await context.close();
  });
}

for (const width of [375, 1280]) {
  test(`every moment and every request on the home page really happens at ${width}px`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width, height: 800 }, reducedMotion: "reduce" });
    const page = await context.newPage();
    const errors = troubles(page);
    await page.goto("/");
    const machine = page.locator("#machine");
    await machine.scrollIntoViewIfNeeded();
    const overlay = machine.locator(".stream > iframe").contentFrame().locator("body");
    const props = machine.locator(".props");
    const made = {
      raid: () => expect(overlay).toContainText("GrumpyWaffle"),
      gift: () => expect(props).toContainText("x50"),
      song: () => expect(overlay).toContainText("Playing Midnight Toast"),
      // The spam was on the stream, and the overlay took it away.
      spam: () => expect(overlay).not.toContainText("CHEAP VIEWERS"),
      poll: () => expect(props.locator(".option.won")).toContainText("51%"),
      ai: () => expect(props.locator(".deaths b")).toHaveText("3"),
      heart: () => expect(props.locator(".heart b")).toHaveText("141"),
      brb: () => expect(props.locator("iframe").last().contentFrame().locator("body")).toContainText("Be right back"),
    };
    expect(await machine.locator("[data-moment]").evaluateAll((keys) => keys.map((key) => key.dataset.moment))).toEqual(Object.keys(made));
    for (const [id, check] of Object.entries(made)) {
      await machine.locator(`[data-moment="${id}"]`).click();
      await expect(machine.locator(`[data-moment="${id}"]`)).toHaveAttribute("aria-pressed", "true");
      await expect(machine.locator(".chain li:not(.when):not(.done)")).toHaveCount(0);
      await check();
      // The two pages of the break cover the whole stream, one over the other.
      for (const box of await props.locator("iframe").evaluateAll((all) => all.map((one) => one.offsetTop + one.offsetLeft))) expect(box).toBe(0);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    // Asked in plain words: the request is written out, its steps are made, and the stream has it.
    const ask = page.locator("#ask");
    await ask.scrollIntoViewIfNeeded();
    const paper = ask.locator("iframe.notes").contentFrame().locator("body");
    const got = {
      chat: () => expect(ask.locator("iframe.notes")).toHaveCSS("opacity", "1"),
      crown: () => expect(ask.locator(".crown img")).toHaveCount(11),
      butterflies: () => expect(ask.locator(".butterfly")).toHaveCount(11),
      lights: () => expect(paper).toContainText("!light blue"),
      raven: () => expect(ask.locator(".caw")).toContainText("Nobody"),
    };
    expect(await ask.locator("[data-ask]").evaluateAll((keys) => keys.map((key) => key.dataset.ask))).toEqual(Object.keys(got));
    for (const [id, check] of Object.entries(got)) {
      const key = ask.locator(`[data-ask="${id}"]`);
      await key.click();
      await expect(ask.locator(`.ask-box[data-done="${id}"]`)).toBeVisible();
      await expect(ask.locator(".typed")).toHaveText(await key.getAttribute("title"));
      await expect(ask.locator(".step")).toHaveCount(id === "chat" ? 1 : 2);
      await check();
    }
    // The paper is on the stream itself, not pushed out at its side.
    expect(await ask.locator("iframe.notes").evaluate((frame) => frame.getBoundingClientRect().left - frame.parentElement.getBoundingClientRect().left)).toBeLessThan(60);
    // Earlier requests stay, and the first one starts over.
    await expect(ask.locator(".crown img")).toHaveCount(11);
    await ask.locator('[data-ask="chat"]').click();
    await expect(ask.locator(".crown")).toHaveCount(0);

    // The names that go by stay inside the page, and the word between them stays in its middle.
    const middle = await page.locator(".find .numbers").evaluate((el) => { const box = el.getBoundingClientRect(); return box.left + box.width / 2 - document.documentElement.clientWidth / 2; });
    expect(Math.abs(middle)).toBeLessThan(2);
    expect(await page.locator(".wall-row a").count()).toBeGreaterThan(80);
    expect(errors).toEqual([]);
    await context.close();
  });
}

test("the particles stay where the page has their shape, at any scroll", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce", colorScheme: "dark" });
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-live", "");
  await page.addStyleTag({ content: ".site-header, .dock { visibility: hidden !important; }" });
  // How far the lit rows are from the top and bottom of the title's own box.
  const edges = async () => {
    const box = await page.locator("h1").boundingBox();
    const picture = (await page.screenshot({ animations: "disabled" })).toString("base64");
    return page.evaluate(async ({ picture, box }) => {
      const image = await createImageBitmap(new Blob([Uint8Array.from(atob(picture), (c) => c.charCodeAt(0))]));
      const pad = new OffscreenCanvas(image.width, image.height).getContext("2d");
      pad.drawImage(image, 0, 0);
      const rows = [];
      for (let y = 0; y < image.height; y += 1) {
        const line = pad.getImageData(0, y, image.width, 1).data;
        let lit = 0;
        for (let x = 0; x < line.length; x += 4) if (line[x] > 170) lit += 1;
        if (lit > 12) rows.push(y);
      }
      return [rows[0] - box.y, rows.at(-1) - box.y];
    }, { picture, box });
  };
  await page.waitForTimeout(500);
  const [top, bottom] = await edges();
  for (const scroll of [40, 97, 150]) {
    await page.evaluate((y) => scrollTo({ top: y, behavior: "instant" }), scroll);
    await page.waitForTimeout(200);
    const now = await edges();
    expect(Math.abs(now[0] - top)).toBeLessThan(5);
    expect(Math.abs(now[1] - bottom)).toBeLessThan(5);
  }
  await context.close();
});

test("the home page reads well where the particles can't run", async ({ page }) => {
  const errors = troubles(page);
  await page.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null; });
  await page.goto("/");
  await expect(page.locator("h1")).not.toHaveCSS("color", "rgba(0, 0, 0, 0)");
  await expect(page.locator("#prompt")).toBeHidden();
  for (const scene of await page.locator("[data-field][data-pictures]").all()) await expect(scene.locator("img").first()).toBeVisible();
  expect(errors).toEqual([]);
});

// A phone's driver may take every call and draw nothing, or lack what the particles need: the words must come back.
for (const [what, broken] of [
  ["draw nothing", () => { WebGL2RenderingContext.prototype.drawArrays = () => {}; }],
  ["can't be kept", () => { WebGL2RenderingContext.prototype.checkFramebufferStatus = () => 0; }],
  ["have no worker", () => { globalThis.Worker = class extends EventTarget { constructor() { super(); setTimeout(() => this.dispatchEvent(new Event("error"))); } postMessage() {} terminate() {} }; }],
]) {
  test(`the home page keeps its words when the particles ${what}`, async ({ page }) => {
    const errors = troubles(page);
    await page.addInitScript(broken);
    await page.goto("/");
    await expect(page.locator("#field")).toBeHidden();
    await expect(page.locator("h1")).not.toHaveCSS("color", "rgba(0, 0, 0, 0)");
    await expect(page.locator("#prompt")).toBeHidden();
    expect(errors).toEqual([]);
  });
}

test("the particles ask nothing of a phone that it may not have", async ({ page }) => {
  const errors = troubles(page);
  await page.addInitScript(() => {
    // An iPhone without float drawing, and its address bar going away while the page scrolls.
    const real = WebGL2RenderingContext.prototype.getExtension;
    WebGL2RenderingContext.prototype.getExtension = function (name) { return /float/.test(name) ? null : real.call(this, name); };
    const compile = WebGL2RenderingContext.prototype.shaderSource;
    globalThis.shaders = [];
    WebGL2RenderingContext.prototype.shaderSource = function (shader, source) { globalThis.shaders.push(source); compile.call(this, shader, source); };
  });
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-live", "");
  await page.waitForTimeout(2500);
  await expect(page.locator("html")).toHaveAttribute("data-live", "");
  // pow() of a number below zero is "not a number" on Apple's chips, and every point it touches is gone.
  const code = (await page.evaluate(() => globalThis.shaders)).join("\n").replaceAll(/\/\/.*/g, "");
  expect(code).toContain("floatBitsToUint");
  expect(code).not.toContain("pow(");
  expect(errors).toEqual([]);
});

for (const locale of ["en-US", "pt-BR"]) {
  test(`search finds pages, triggers and overlays in ${locale}`, async ({ browser }) => {
    const context = await browser.newContext({ locale });
    const page = await context.newPage();
    let down = true;
    await page.route("**/search/*.json", (route) => (down ? route.abort() : route.continue()));
    await page.goto("/guides/");
    await page.keyboard.press("Control+k");
    const box = page.getByRole("combobox");
    await expect(box).toBeFocused();
    // A failed download says so, and the next key tries again.
    await expect(page.locator("[data-search-note]")).toBeVisible();
    down = false;
    await box.fill("play sound");
    await expect(page.getByRole("option").first()).toContainText("Play Sound");
    await expect(page.getByRole("option").first().locator("svg")).toBeVisible();
    await expect(page.locator("[data-search-note]")).toBeHidden();
    await box.fill("zzzzqqq");
    await expect(page.locator("[data-search-note]")).toBeVisible();
    await box.fill("subathon");
    await expect(page.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
    await box.fill("goal");
    await expect(page.getByRole("option").nth(1)).toBeVisible();
    await box.press("ArrowDown");
    await expect(page.getByRole("option").nth(1)).toHaveAttribute("aria-selected", "true");
    await box.press("ArrowUp");
    await expect(page.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
    await box.fill("subathon");
    await expect(page.getByRole("option").first()).toContainText("Subathon");
    await box.press("Enter");
    await expect(page).toHaveURL(/\/marketplace\/#subathon$/);
    await expect(page.locator("#pack-dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/\/marketplace\/$/);
    await context.close();
  });
}

test("the search box of a missing page speaks Portuguese", async ({ browser }) => {
  const context = await browser.newContext({ locale: "pt-BR" });
  const page = await context.newPage();
  await page.goto("/nothing-here/");
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox", { name: "Buscar" }).fill("zzzzqqq");
  await expect(page.locator("[data-search-note]")).toHaveText("Nada encontrado.");
  await context.close();
});

test("a visitor downloads no words, sign-in or packager they don't use", async ({ page }) => {
  await page.route("**/api/pilot", (route) => route.fulfill({
    json: { enabled: true, url: "http://auth.test", key: "test-public-key" },
  }));
  const scripts = [];
  page.on("response", (response) => {
    if (response.url().includes("/_astro/") && response.url().endsWith(".js")) scripts.push(response.text());
  });
  const loaded = async (path) => {
    scripts.length = 0;
    await page.goto(path, { waitUntil: "networkidle" });
    const code = (await Promise.all(scripts)).join("\n");
    return ["Página não encontrada", "GoTrueClient", "filename too long"].filter((text) => code.includes(text));
  };
  for (const path of ["/", "/guides/", "/marketplace/"]) expect(await loaded(path), path).toEqual([]);
  // A saved session needs the auth library.
  await page.evaluate(() => localStorage.setItem("streamerz-pilot-auth.test", "{}"));
  expect(await loaded("/marketplace/")).toEqual(["GoTrueClient"]);
  await page.evaluate(() => localStorage.clear());
  // Portuguese is picked by visiting it, so it comes last.
  expect(await loaded("/pt-br/")).toEqual([]);
  expect(await loaded("/pt-br/marketplace/")).toEqual(["Página não encontrada"]);
});

test("an overlay's details open without the network, found by its English words too", async ({ page, context }) => {
  await page.goto("/pt-br/marketplace/", { waitUntil: "networkidle" });
  await context.setOffline(true);
  await page.locator("#mk-search").fill("hand-drawn doodles");
  await expect(page.locator("[data-official-card]:visible")).toHaveCount(1);
  await page.locator('[data-inspect-official="theme-doodles"]').click();
  await expect(page.locator("#pack-dialog")).toBeVisible();
  await expect(page.locator("#pack-dialog-body")).toContainText("Twitch, Kick, YouTube, TikTok");
});

test("the overlay pages of the home page rest out of sight and carry on in sight", async ({ page }) => {
  await page.goto("/");
  await page.locator("#sets").scrollIntoViewIfNeeded();
  await expect(page.locator("#sets .screen.wide iframe")).toHaveCount(5);
  await page.frameLocator('#sets .screen.wide iframe[data-page="background"]').locator("canvas").waitFor({ state: "attached" });
  const drawn = () => {
    const background = page.frames().find((frame) => frame.url().includes("/doodles/background#"));
    return background.evaluate(async () => {
      const brush = CanvasRenderingContext2D.prototype, own = brush.drawImage;
      let calls = 0;
      brush.drawImage = function (...args) { calls += 1; return own.apply(this, args); };
      await new Promise((done) => setTimeout(done, 600));
      brush.drawImage = own;
      return calls;
    });
  };
  await expect.poll(drawn).toBeGreaterThan(0);
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await expect.poll(drawn).toBe(0);
  await page.locator("#sets").scrollIntoViewIfNeeded();
  await expect.poll(drawn).toBeGreaterThan(0);
});

test("browsers keep the files of a page and ask again for the page itself", async ({ request }) => {
  const kept = async (path) => {
    const answer = await request.get(path);
    expect(answer.status(), path).toBe(200);
    return answer.headers()["cache-control"];
  };
  for (const path of ["/", "/pt-br/", "/guides/"]) expect(await kept(path)).toBe("public, max-age=0, must-revalidate");
  const html = await (await request.get("/")).text();
  const files = [...html.matchAll(/(?:href|src)="(\/(?:_astro\/|[\w-]+\.(?:js|css)\?v=)[^"]+)"/g)].map(([, path]) => path);
  expect(files.filter((path) => path.includes("?v="))).toHaveLength(4);
  for (const path of files) expect(await kept(path), path).toMatch(/^public, max-age=3600/);
  expect(await kept("/images/streamerz.svg")).toMatch(/^public, max-age=3600/);
  expect(await kept("/sets/doodles/chat")).toBe("public, max-age=300");
  expect(await kept("/sets/fonts/cinzel-decorative.woff2")).toMatch(/^public, max-age=3600/);
  // A missing file must not stay missing in a browser for long.
  expect((await request.get("/_astro/missing.js")).headers()["cache-control"]).not.toContain("immutable");
});

test("a page has the same styles in every language", async ({ request }) => {
  const styles = async (path) => {
    const html = await (await request.get(path)).text();
    return [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(([, href]) => href).sort();
  };
  for (const path of [...localizedRoutes, "/guides/chat/"]) {
    const english = await styles(path);
    expect(english.length).toBeGreaterThan(1);
    expect(await styles("/pt-br" + path), path).toEqual(english);
  }
});

test("search engines get both languages and no private pages", async ({ request }) => {
  const sitemap = await (await request.get("/sitemap.xml")).text();
  expect(sitemap).toContain("<loc>https://streamerz.app/pt-br/</loc>");
  expect(sitemap).toContain('hreflang="pt-BR" href="https://streamerz.app/pt-br/marketplace/"');
  expect(sitemap).not.toMatch(/\/(account|pilot)\//);
  expect(await (await request.get("/robots.txt")).text()).not.toContain("/pilot/");
  expect((await request.get("/sets/doodles/chat")).headers()["x-robots-tag"]).toBe("noindex");
  expect(await (await request.get("/account/")).text()).toContain('name="robots" content="noindex"');
});
