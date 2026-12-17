import { test, expect } from "@playwright/test";
import { unzipSync, strFromU8 } from "fflate";
import { readFile } from "node:fs/promises";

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
    for (const [theme, ink] of [["light", "rgb(255, 255, 255)"], ["dark", "rgb(20, 35, 56)"]]) {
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
        await expect(action).toHaveCSS("font-weight", "650");
      }
    }
  });

  test("public site, liquid glass, official logo, theme popover, Studio, Marketplace & guides at " + width + "px", async ({
    page,
    request,
  }) => {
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
    await expect(page.locator("#liquid-glass-lens")).toHaveCount(1);
    await expect(page.locator("#liquid-glass-pill")).toHaveCount(1);

    await expect(page.getByRole("heading", { level: 1 })).toContainText("Stream automation");

    await expect(page.getByRole("heading", { name: "Live setup backup" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "AI overlays" })).toBeVisible();

    // Screenshot switcher + native <dialog> lightbox
    const shot = page.locator("#shot-img");
    await expect(shot).toBeVisible();
    expect(await shot.evaluate((img) => img.complete && img.naturalWidth > 0)).toBeTruthy();
    await page.locator('#shot-picker button[data-shot-id="overlays"]').click();
    await expect(shot).toHaveAttribute("src", "/images/overlays.webp");
    await page.locator('#shot-picker button[data-shot-id="servers"]').click();
    await expect(shot).toHaveAttribute("src", "/images/servers.webp");

    await page.locator("#zoom-trigger").click();
    await expect(page.locator("#shot-lightbox")).toHaveAttribute("open", "");
    await page.locator('#shot-lightbox button[aria-label="Close"]').click();
    await expect(page.locator("#shot-lightbox")).not.toHaveAttribute("open", "");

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
    await expect(page.locator('#st-preset option[value="neon"]')).toHaveAttribute("hidden", "");
    await page.getByLabel("Style").selectOption("broadcast");
    await selectTemplate("starting-soon");
    await expect(page.getByLabel("Style")).toBeHidden();
    await selectTemplate("clock");
    await expect(page.getByLabel("Name", { exact: true })).toHaveValue("My stream clock");
    await page.goto("/studio/?template=goal");
    await expect(page.getByLabel("Style")).toHaveValue("broadcast");
    await expect(page.locator("#stage-render")).toHaveAttribute("data-style", "broadcast");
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
      "files/index.html",
      "files/overlay.css",
      "files/overlay.js",
      "template.json",
    ]);
    expect(JSON.parse(strFromU8(files["template.json"])).format).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    // Marketplace: 24 official overlays searchable & inspectable
    await page.goto("/marketplace/");
    await expect(page.locator("[data-official-card]")).toHaveCount(24);
    await expect(page.locator("#community-section")).toBeHidden();
    await expect(page.locator("#mk-source")).toBeHidden();
    await page.locator("#mk-search").fill("not-an-overlay-12345");
    await expect(page.locator("#official-section")).toBeHidden();
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(page.locator("[data-official-card]:visible")).toHaveCount(24);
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
    await page.getByRole("link", { name: /^Build an automation/ }).click();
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
    const link = page.locator("main [data-download]");
    const options = page.getByRole("link", { name: "Other options" });
    if (download) {
      await expect(link).toHaveAttribute("href", `https://github.com/PedroZamecki/streamerz/releases/latest/download/${download}`);
      await expect(link).toHaveAccessibleName(`Download for ${platform}`);
      await options.click();
      await expect(page.locator(`[data-install-platform="${platform.toLowerCase()}"]`)).toHaveClass(/btn-primary/);
    } else {
      await expect(link).toHaveAttribute("href", "/guides/install/");
      await expect(options).toBeHidden();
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
    await expect(page.locator("main [data-release-version]")).toContainText("v1.12.3");
    await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Automatize suas transmissões no computador");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://streamerz.app/");
    await expect(page.locator("link[hreflang]")).toHaveCount(0);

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

    // Old /pt-br/ links choose Portuguese and drop the prefix.
    await page.goto("/pt-br/terms/");
    expect(path()).toBe("/terms/");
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

for (const width of [375, 1280]) {
  test("inspect landscape and portrait HUD crops at " + width, async ({ page }) => {
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/#canvases");
    const demo = page.locator("#canvases");
    await demo.getByRole("button", { name: "Highlight crops" }).click();
    for (const game of ["League of Legends", "Minecraft"]) {
      await demo.getByRole("button", { name: game }).click();
      const visible = demo.locator("figure:visible");
      await expect(visible).toHaveCount(1);
      await expect(visible.locator("span").last()).toHaveCSS("opacity", "1");
      for (const [index, ratio] of ["16:9", "9:16"].entries()) {
        const image = visible.getByRole("img", { name: game + " " + ratio });
        await image.scrollIntoViewIfNeeded();
        await expect.poll(() => image.evaluate(el => [el.naturalWidth, el.naturalHeight]))
          .toEqual(index ? [1080,1920] : [1920,1080]);
      }
    }
    await demo.getByRole("button", { name: "Highlight crops" }).click();
    await expect(demo.locator("figure:visible span").first()).toHaveCSS("opacity", "0");
    expect(await demo.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(errors).toEqual([]);
  });
}
