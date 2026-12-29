import { test, expect } from "@playwright/test";
import { unzipSync, strFromU8 } from "fflate";
import { readFile, readdir } from "node:fs/promises";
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
      for (const route of ["/", "/guides/install/"]) {
        await page.goto(route);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await expect(page.locator(`.brand .logo-${theme}:visible`)).toHaveCount(2);
        await expect(page.locator(".brand img:visible")).toHaveCount(2);
        await expect(page.locator("#theme-trigger .theme-glyph-system")).toBeVisible();
        const action = page.locator("main .btn-primary").first();
        await expect(action).toHaveCSS("color", ink);
        await expect(action).toHaveCSS("font-weight", "500");
      }
    }
  });

  test("public site, official logo, theme popover, overlays & guides at " + width + "px", async ({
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

    // The overlay maker is gone; its address leads to the overlays.
    await page.goto("/studio/?template=goal");
    await expect(page).toHaveURL(/\/marketplace\/$/);

    // Every overlay can be found, says what it is, and opens.
    await page.goto("/marketplace/");
    await expect(page.locator("[data-official-card]")).toHaveCount(BUILTIN_OVERLAYS.length);
    for (const about of await page.locator("[data-official-card] > p").allTextContents()) expect(about.length).toBeGreaterThan(15);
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
  test("the account signs in by code, shows what is in it, and recovers from failures at " + width + "px", async ({ page }) => {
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

    let profile = { user_id: user.id, handle: "tester", display_name: "Tester", bio: "Kept as it was.", creator_enabled: true };
    let backups = [{ id: "30000000-0000-4000-8000-000000000001", label: "Before the marathon", desktop_version: "v1.16.0", size_bytes: 2048, created_at: "2026-12-20T18:00:00Z" }];
    let devices = [
      { id: "40000000-0000-4000-8000-000000000001", device_name: "Gaming PC", platform: "windows", app_version: "1.16.0", last_seen_at: "2026-12-24T18:00:00Z", revoked_at: null },
      { id: "40000000-0000-4000-8000-000000000002", device_name: "Old laptop", platform: "linux", app_version: "1.9.0", last_seen_at: null, revoked_at: "2026-01-01T00:00:00Z" },
    ];
    let designs = [{ id: "50000000-0000-4000-8000-000000000001", template_kind: "clock", title: "My clock", config: {}, owned: true, updated_at: "2026-12-01T18:00:00Z" }];
    const unlocked = [{ id: "50000000-0000-4000-8000-000000000002", template_kind: "pack", title: "Neon pack" }];
    // Each of these fails the first time, as a bad connection would.
    const failing = new Set(["GET /api/backups", "DELETE /api/devices/" + devices[0].id]);

    await page.route("**/api/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      const method = route.request().method();
      if (path === "/api/pilot" || path === "/api/releases/latest") return route.fallback();
      expect(route.request().headers().authorization).toBe("Bearer " + token);
      if (failing.delete(method + " " + path)) return route.fulfill({ status: 503, json: {} });

      const without = (list) => list.filter(({ id }) => !path.endsWith(id));
      if (method === "DELETE") {
        [backups, devices, designs] = [backups, devices, designs].map(without);
        return route.fulfill({ json: {} });
      }
      if (path === "/api/profile") {
        if (method === "PUT") profile = { ...profile, ...route.request().postDataJSON() };
        return route.fulfill({ json: { profile } });
      }
      if (path.startsWith("/api/backups/")) return route.fulfill({ json: { backup: { payload: { theme: "dark" } } } });
      if (path === "/api/backups") return route.fulfill({ json: { backups, maxSnapshots: 5 } });
      if (path === "/api/devices") return route.fulfill({ json: { devices } });
      if (path === "/api/designs") return route.fulfill({ json: { designs } });
      if (path === "/api/entitlements") return route.fulfill({ json: { published: [], unlocked } });
      return route.fulfill({ status: 404, json: {} });
    });

    await page.goto("/pilot/");
    await page.getByLabel("Invited email").fill(user.email);
    await page.getByRole("button", { name: "Send code" }).click();
    await page.getByLabel("Verification code").fill("123456");
    await page.getByRole("button", { name: "Verify" }).click();

    // Everything is on one page and says what it is.
    const part = (name) => page.locator(".account-part", { has: page.getByRole("heading", { name }) });
    const computers = part("Your computers"), saved = part("Backups"), overlays = part("Overlays and packs");
    await expect(computers).toContainText("Gaming PC");
    await expect(computers).toContainText("Windows, Streamerz 1.16.0, last used");
    await expect(computers).not.toContainText("Old laptop");
    await expect(overlays).toContainText("Accounts > My packs");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    // The cards reach the right edge of the page's title area.
    const edge = (locator) => locator.evaluate((el) => el.getBoundingClientRect().right);
    const [container, card] = await Promise.all([edge(page.locator("#account")), edge(computers)]);
    expect(Math.abs(container - card)).toBeLessThan(1);

    // A list that can't be read says so and offers another try.
    await expect(saved).toContainText("Could not load this.");
    await saved.getByRole("button", { name: "Try again" }).click();
    await expect(saved).toContainText("Before the marathon");
    await expect(saved).toContainText("1 of 5");
    const [file] = await Promise.all([page.waitForEvent("download"), saved.getByRole("button", { name: "Download: Before the marathon" }).click()]);
    expect(file.suggestedFilename()).toBe("before-the-marathon.json");
    expect(JSON.parse(await readFile(await file.path(), "utf8"))).toEqual({ theme: "dark" });

    // A saved overlay is packed as the file Streamerz imports.
    const [pack] = await Promise.all([page.waitForEvent("download"), overlays.getByRole("button", { name: "Download: My clock" }).click()]);
    expect(pack.suggestedFilename()).toBe("my-clock.streamerz");
    const files = unzipSync(new Uint8Array(await readFile(await pack.path())));
    expect(Object.keys(files).sort()).toEqual([
      "actions.json",
      ...["index.html", "overlay.css", "overlay.js", ...FONT_FILES].map((name) => "files/" + name).sort(),
      "template.json",
    ]);
    expect(JSON.parse(strFromU8(files["template.json"])).name).toBe("My clock");

    // Nothing goes away without a yes, and one that failed can be tried again.
    const dialog = page.getByRole("dialog");
    await computers.getByRole("button", { name: "Sign out: Gaming PC" }).click();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    expect(devices).toHaveLength(2);
    await computers.getByRole("button", { name: "Sign out: Gaming PC" }).click();
    await dialog.getByRole("button", { name: "Sign out" }).click();
    await expect(dialog.getByRole("status")).toContainText("Try again");
    await dialog.getByRole("button", { name: "Sign out" }).click();
    await expect(dialog).toBeHidden();
    await expect(computers).toContainText("No computers yet.");
    for (const [list, name, empty] of [[saved, "Before the marathon", "No backups yet."], [overlays, "My clock", "Neon pack"]]) {
      await list.getByRole("button", { name: "Delete: " + name }).click();
      await dialog.getByRole("button", { name: "Delete" }).click();
      await expect(list).not.toContainText(name);
      await expect(list).toContainText(empty);
    }

    // The profile is saved, with what the page doesn't show left as it was.
    await page.getByLabel("Name", { exact: true }).fill("Tess");
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page.locator("#notice")).toHaveText("Profile saved.");
    expect(profile).toMatchObject({ handle: "tester", display_name: "Tess", bio: "Kept as it was.", creator_enabled: true });
    await page.reload();
    await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Tess");
    await page.locator(".account-me").getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByRole("button", { name: "Send code" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "What an account is for" })).toBeVisible();
    expect(authCalls).toContain("/auth/v1/logout");
    expect(errors).toEqual(Array(2).fill(
      "Failed to load resource: the server responded with a status of 503 (Service Unavailable)",
    ));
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
      const install = page.locator("header").getByRole("link", { name: "Baixar" });
      await expect(install).toHaveClass(/btn-primary/);
      expect((await install.boundingBox()).x).toBeGreaterThan((await account.boundingBox()).x);
    }

    await page.locator("footer").getByRole("link", { name: "Overlays" }).click();
    expect(path()).toBe("/marketplace/");
    await expect(page.getByRole("heading", { name: "Caixa de alertas" })).toBeVisible();
    await expect(page.getByText("Todos são grátis e vêm com o Streamerz.")).toBeVisible();

    await page.goto("/guides/install/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Instalar o Streamerz v1.12.3");
    await expect(page.getByRole("link", { name: "AppImage para Linux" })).toHaveAttribute("href", /\/releases\/latest\/download\//);
    await page.goto("/guides/automation/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Criar uma automação");
    await page.goto("/guides/chat/");
    const chat = page.locator("[data-guide-body]");
    const fallback = page.getByText("Este guia ainda não foi traduzido.");
    if (await chat.getAttribute("lang") === "pt-BR") {
      await expect(chat.getByRole("heading", { name: "Conta e busca do TikTok" })).toBeVisible();
      await expect(fallback).toHaveCount(0);
    } else {
      // A release from before the translated guides still serves the English article.
      await expect(chat).toHaveAttribute("lang", "en");
      await expect(fallback).toBeVisible();
    }

    await page.goto("/account/");
    await expect(page.locator("#notice")).toContainText("As contas estão fechadas por enquanto");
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
  test(`the home page shows its chat, overlays and both formats at ${width}px`, async ({ browser }) => {
    test.setTimeout(90_000);
    const context = await browser.newContext({ viewport: { width, height: 800 }, reducedMotion: "reduce" });
    const page = await context.newPage();
    const errors = troubles(page);
    await page.goto("/");
    if (width >= 768) {
      // Desktop: sharp particles take over the headline, while the text stays in DOM for readers.
      await expect(page.locator("html")).toHaveAttribute("data-live", "");
      await expect(page.locator("html")).toHaveAttribute("data-live-text", "");
      await expect(page.locator("h1")).toHaveCSS("color", "rgba(0, 0, 0, 0)");
    } else {
      // Phones: headlines and big numbers stay crisp real text from the first painted frame.
      await expect(page.locator("h1")).not.toHaveCSS("color", "rgba(0, 0, 0, 0)");
      await expect(page.locator(".numbers")).not.toHaveCSS("color", "rgba(0, 0, 0, 0)");
      await expect(page.locator("#field")).toBeHidden();
    }
    // Whoever arrives reads what this is before anything else.
    await expect(page.locator(".hero .lead")).toBeInViewport();
    await expect(page.locator(".hero .btn-primary")).toBeInViewport();
    // Every section says what it shows, and no heading sits on top of its lead paragraph.
    for (const section of await page.locator("main > section:not(.hero)").all()) {
      const heading = section.locator("h2");
      await expect(heading).toHaveCount(1);
      if (!(await section.evaluate((el) => el === el.parentElement.lastElementChild))) {
        const lead = section.locator(".lead").first();
        await expect(lead).toHaveText(/\w+ .+\./);
        const [hb, lb] = await Promise.all([heading.boundingBox(), lead.boundingBox()]);
        if (hb && lb) expect(lb.y).toBeGreaterThanOrEqual(hb.y + hb.height + 6);
      }
    }

    // Lines from every platform keep arriving in one list, and visitors can filter, reply and moderate.
    const last = () => page.locator("#feed li").last().textContent();
    await page.locator("#feed").scrollIntoViewIfNeeded();
    const line = await last();
    await expect.poll(last).not.toBe(line);
    await expect(page.locator("#feed li")).toHaveCount(5);
    await page.locator('.feed-filters [data-platform="kick"]').click();
    await expect(page.locator('#feed li[data-platform="kick"]')).toHaveCount(5);
    await page.locator('.feed-filters [data-platform="all"]').click();
    const reply = page.locator(".feed-reply input");
    await reply.fill("hello unified chat");
    await reply.press("Enter");
    await expect(page.locator("#feed li").last()).toContainText("hello unified chat");
    await page.locator("#feed li .feed-mod").last().click();
    await expect(page.locator("#feed")).not.toContainText("hello unified chat");

    // The same stream runs wide and tall, and its controls trigger both together.
    const streams = page.locator("#streams");
    await streams.scrollIntoViewIfNeeded();
    for (const side of ["wide", "tall"]) {
      await expect(streams.locator(`[data-side=${side}] iframe`).first().contentFrame().locator("body")).toContainText("tofu_wizard", { timeout: 20_000 });
    }
    await streams.locator('[data-stream-send="raid"]').click();
    for (const side of ["wide", "tall"]) {
      await expect(streams.locator(`[data-side=${side}] iframe`).first().contentFrame().locator("body")).toContainText("viewers", { timeout: 10_000 });
    }

    const deck = page.locator("#sets");
    await deck.scrollIntoViewIfNeeded();
    await expect(deck.locator("[data-screen=wide] iframe")).toHaveCount(5);
    // Sound toggle lives in the corner of the preview, not as a separate deck key below.
    await expect(deck.locator(".deck [data-loud]")).toHaveCount(0);
    await expect(deck.locator(".screen.wide .preview-sound[data-loud]")).toHaveCount(1);
    await deck.getByRole("button", { name: "Arcana" }).click();
    await expect(deck).toHaveAttribute("data-set", "arcana");
    await expect(deck.locator('[data-screen=wide] iframe[src^="/sets/arcana/"]')).toHaveCount(5);
    await deck.getByRole("button", { name: "Break" }).click();
    await expect(deck).toHaveAttribute("data-scene", "brb");
    await expect(deck.locator("[data-screen=wide] .camera")).toBeHidden();
    // A refused or missing camera leaves the button unpressed and explains what happened.
    await page.evaluate(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("no", "NotAllowedError")); });
    await deck.getByRole("button", { name: "Your camera" }).click();
    await expect(deck.getByRole("button", { name: "Your camera" })).toHaveAttribute("aria-pressed", "false");
    await expect(deck.locator("[data-camera-note]")).toContainText("Camera access was blocked");
    await deck.getByLabel("Your channel").fill("moss_garden");
    await expect(deck.locator("[data-screen=wide]").frameLocator('iframe[data-page="brb"]').locator("body")).toContainText("moss_garden");
    await deck.getByRole("button", { name: "Raid" }).click();
    await expect(deck.locator("[data-screen=wide]").frameLocator('iframe[data-page="alerts"]').locator("body")).toContainText("214");

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
    await context.close();
  });
}

test("every look has its files, its camera where its frame is, and one canvas that is heard", async ({ page }) => {
  // Every look has ten pages.
  test.slow();
  const errors = troubles(page);
  // The particles have tests of their own.
  await page.addInitScript(() => {
    const own = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...more) { return kind === "webgl2" ? null : own.call(this, kind, ...more); };
  });
  await page.goto("/");
  const deck = page.locator("#sets");
  await deck.scrollIntoViewIfNeeded();
  await deck.getByLabel("Your channel").fill("moss_garden");
  await deck.getByRole("button", { name: "Sound" }).click();
  for (const key of await deck.locator("button[data-set]").all()) {
    const slug = await key.getAttribute("data-set");
    await key.click();
    await expect(deck).toHaveAttribute("data-set", slug);
    await expect(deck).not.toHaveAttribute("data-loading", "");
    const { camera } = JSON.parse(await readFile(`public/sets/${slug}/scenes.json`, "utf8")).scenes.find(({ name }) => name === "Just Chatting");
    const place = await deck.locator("[data-screen=wide] .camera").evaluate((el) => [el.offsetLeft / el.parentElement.offsetWidth * 1920, el.offsetWidth / el.parentElement.offsetWidth * 1920]);
    expect(Math.abs(place[0] - camera.x) + Math.abs(place[1] - camera.w), slug).toBeLessThan(12);
    const volume = (side) => deck.locator(`[data-screen=${side}] iframe[data-page="alerts"]`).contentFrame().locator("body").evaluate(() => window.streamerz?.settings.volume);
    await expect.poll(() => volume("wide"), slug).toBe(45);
    expect(await volume("tall"), slug).toBe(0);
    await expect(deck.locator('[data-screen=wide] iframe[data-page="frame"]').contentFrame().locator("body")).toContainText("moss_garden", { ignoreCase: true });
  }
  expect(errors).toEqual([]);
});

for (const width of [375, 1280]) {
  test(`chat makes everything happen on the home page at ${width}px`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width, height: 800 }, reducedMotion: "reduce" });
    const page = await context.newPage();
    const errors = troubles(page);
    await page.addInitScript(() => {
      // A camera of a drawn picture, and how it ends.
      navigator.mediaDevices.getUserMedia = async () => {
        const canvas = document.createElement("canvas"), pad = canvas.getContext("2d");
        setInterval(() => { pad.fillStyle = `hsl(${performance.now() / 9} 90% 50%)`; pad.fillRect(0, 0, 300, 150); }, 40);
        return (globalThis.taken = canvas.captureStream());
      };
      const own = globalThis.AudioContext;
      globalThis.AudioContext = class extends own { constructor() { super(); globalThis.player = this; } };
    });
    await page.goto("/");
    if (width >= 768) await expect(page.locator("html")).toHaveAttribute("data-live", "");
    else await expect(page.locator("#show canvas.show-stage")).toBeVisible();
    const show = page.locator("#show"), cue = show.locator(".cue"), so = show.locator(".so");
    await show.scrollIntoViewIfNeeded();
    const acts = Object.fromEntries(JSON.parse(await show.getAttribute("data-acts")).map((act) => [act.id, act]));
    const prizes = acts.wheel.prizes.map((prize) => acts.wheel.after.replace("{prize}", prize));
    const ids = await show.locator("[data-act]").evaluateAll((keys) => keys.map((key) => key.dataset.act));
    expect(ids).toEqual(["raid", "song", "wheel", "rose", "heart", "train", "camera"]);
    for (const id of ids) {
      const key = show.locator(`[data-act="${id}"]`);
      await key.click();
      await expect(key).toHaveAttribute("aria-pressed", "true");
      await expect(cue).toContainText(acts[id].text);
      if (id !== "wheel") await expect(so).toHaveText(acts[id].so);
      else await expect.poll(async () => prizes.includes(await so.textContent())).toBe(true);
      if (id === "song") {
        expect(await page.evaluate(() => player.state)).toBe("running");
        await expect(show.locator("[data-stop-music]")).toBeVisible();
      }
      // The song ends with its scene, and leaves nothing running.
      if (id === "wheel") {
        await expect(show.locator("[data-stop-music]")).toBeHidden();
        await expect.poll(() => page.evaluate(() => player.state)).toBe("suspended");
      }
      if (id === "camera") {
        await expect(show.locator(".camera-stage video")).toBeVisible();
      }
    }
    // Stopping the song directly via the Stop music button suspends audio cleanly.
    await show.locator('[data-act="song"]').click();
    await expect(show.locator("[data-stop-music]")).toBeVisible();
    await show.locator("[data-stop-music]").click();
    await expect(show.locator("[data-stop-music]")).toBeHidden();
    await expect.poll(() => page.evaluate(() => player.state)).toBe("suspended");
    // Pressed again, the camera is given back.
    await show.locator('[data-act="camera"]').click();
    await expect(show.locator(".camera-stage video")).toBeVisible();
    await show.locator('[data-act="camera"]').click();
    await expect.poll(() => page.evaluate(() => taken.getTracks().every((track) => track.readyState === "ended"))).toBe(true);
    await expect(show).toHaveAttribute("data-act", "words");
    // Missing camera reports clearly to the visitor.
    await page.evaluate(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("missing", "NotFoundError")); });
    await show.locator('[data-act="camera"]').click();
    await expect(show.locator("[data-camera-note]")).toContainText("No camera was found");
    await show.getByLabel("Say something").fill("hello from the test");
    await expect(cue).toContainText("hello from the test");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
    await context.close();
  });

  test(`every moment and every request on the home page really happens at ${width}px`, async ({ browser }) => {
    // Seven moments and five requests, each waited for: over half a minute on a busy computer.
    test.slow();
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
      song: async () => {
        await expect(overlay).toContainText("Playing Midnight Toast");
        await expect(props.locator(".music-ctl")).toBeVisible();
        await expect(props.locator(".song-time")).toContainText("2:48");
      },
      // The spam was on the stream, and the overlay took it away, with a ticking timeout clock.
      spam: async () => {
        await expect(overlay).not.toContainText("CHEAP VIEWERS");
        await expect(props.locator(".timeout-clock")).toContainText(":");
      },
      poll: async () => {
        await expect(props.locator(".option.won")).toContainText("51%");
        // Clicking an option really votes and updates the tally.
        const before = await props.locator(".option").first().locator(".share").textContent();
        await props.locator(".option").first().click();
        await expect(props.locator(".option").first().locator(".share")).not.toHaveText(before);
      },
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

    // Every name that goes by opens a part of the guides that is there.
    const links = await page.locator(".passing ul:not([aria-hidden]) a").evaluateAll((all) => all.map((one) => one.getAttribute("href")));
    expect(links.length).toBeGreaterThan(20);
    const pages = new Map(await Promise.all([...new Set(links.map((link) => link.split("#")[0]))].map(async (path) => {
      const answer = await page.request.get(path);
      return [path, answer.status() === 200 ? await answer.text() : ""];
    })));
    for (const link of links) {
      const [path, id] = link.split("#");
      expect(pages.get(path), link).toContain(`id="${id}"`);
    }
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
      for (let y = Math.max(0, Math.floor(box.y - 40)); y < box.y + box.height + 10; y += 1) {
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
  await expect(page.locator(".numbers")).toBeVisible();
  // What only the particles can show isn't promised.
  await expect(page.locator("#show")).toHaveCount(0);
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
    await expect(page.locator("#show")).toHaveCount(0);
    await expect(page.locator("h1")).not.toHaveCSS("color", "rgba(0, 0, 0, 0)");
    await expect(page.locator(".numbers")).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test("the particles ask nothing of a device that it may not have", async ({ page }) => {
  const errors = troubles(page);
  await page.addInitScript(() => {
    // A GPU without float drawing extensions.
    const real = WebGL2RenderingContext.prototype.getExtension;
    WebGL2RenderingContext.prototype.getExtension = function (name) { return /float/.test(name) ? null : real.call(this, name); };
    const compile = WebGL2RenderingContext.prototype.shaderSource;
    globalThis.shaders = [];
    WebGL2RenderingContext.prototype.shaderSource = function (shader, source) { globalThis.shaders.push(source); compile.call(this, shader, source); };
  });
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-live", "");
  await page.waitForTimeout(1800);
  await expect(page.locator("html")).toHaveAttribute("data-live", "");
  // pow() of a number below zero is "not a number" on Apple's chips, and every point it touches is gone.
  const code = (await page.evaluate(() => globalThis.shaders)).join("\n").replaceAll(/\/\/.*/g, "");
  expect(code).toContain("floatBitsToUint");
  expect(code).not.toContain("pow(");
  expect(errors).toEqual([]);
});

test("opening an overlay dialog on mobile does not cross-fade page text through it", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  const errors = troubles(page);
  await page.goto("/marketplace/");
  const oldRootHidden = await page.evaluate(() =>
    [...document.styleSheets].some((sheet) => {
      try {
        return [...sheet.cssRules].some((rule) => /view-transition-old\(root\)/.test(rule.cssText) && /opacity:\s*0/.test(rule.cssText));
      } catch { return false; }
    }),
  );
  expect(oldRootHidden).toBe(true);
  await page.locator('[data-inspect-official]').first().tap();
  await expect(page.locator("#pack-dialog")).toHaveAttribute("open", "");
  expect(errors).toEqual([]);
  await context.close();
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

// A guide's heading becomes an id too: "Search" once took the search box's, and Ctrl K broke on that page.
test("no page gives two things the same id", async () => {
  const pages = (await readdir("dist", { recursive: true })).filter((name) => name.endsWith(".html") && !name.startsWith("sets"));
  expect(pages.length).toBeGreaterThan(100);
  for (const name of pages) {
    const ids = [...(await readFile("dist/" + name, "utf8")).matchAll(/<[a-z][^<>]*?\sid="([^"]+)"/gi)].map(([, id]) => id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i), name).toEqual([]);
  }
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
  await page.locator('#sets [data-set="doodles"]').click();
  await expect(page.locator("#sets .screen.wide iframe")).toHaveCount(5);
  // The look before stays on screen until this one has loaded, so the frame is asked for by its set.
  await page.frameLocator('#sets .screen.wide iframe[data-page="background"][src*="/doodles/"]').locator("canvas").waitFor({ state: "attached" });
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
