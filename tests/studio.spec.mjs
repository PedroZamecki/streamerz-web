import { test, expect } from "@playwright/test";
import { unzipSync, strFromU8 } from "fflate";
import { readFile } from "node:fs/promises";
import { FONT_FILES } from "../src/lib/templates.js";

const KINDS = ["clock", "goal", "now-playing", "starting-soon", "alert-card", "multi-chat", "camera-frame"];
const SIZES = {
  clock: "460 × 180",
  goal: "520 × 140",
  "now-playing": "460 × 120",
  "starting-soon": "1920 × 1080",
  "alert-card": "640 × 180",
  "multi-chat": "480 × 720",
  "camera-frame": "640 × 360",
};
const SAMPLES = ["sub", "follow", "tip", "chat", "song", "goal"];

/** Page errors, console errors and CSP violations of a page. */
async function watch(page) {
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  await page.addInitScript(() =>
    document.addEventListener("securitypolicyviolation", (event) =>
      console.error("CSP " + event.violatedDirective + " " + event.blockedURI),
    ),
  );
  return problems;
}

const pick = (page, kind) => page.locator(`#template-tabs button[data-kind="${kind}"]`).click();
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

async function exportPackage(page) {
  const downloading = page.waitForEvent("download");
  await page.locator("#st-export").click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/\.streamerz$/);
  return unzipSync(new Uint8Array(await readFile(await download.path())));
}

/** Opens an exported package the way Streamerz serves it, with a stand-in for its client. */
async function openOverlay(context, files, size) {
  const page = await context.newPage();
  const problems = await watch(page);
  const manifest = JSON.parse(strFromU8(files["template.json"]));
  const settings = Object.fromEntries(manifest.meta.variables.map((v) => [v.name, v.default]));
  await page.setViewportSize(size ?? manifest.meta.template.pages[0]);
  await page.addInitScript((values) => {
    const hooks = (window.hooks = {});
    window.streamerz = {
      settings: values,
      platforms: { twitch: { name: "Twitch" }, kick: { name: "Kick" } },
      onSettings(fn) {
        hooks.settings = fn;
        fn(values);
      },
      alerts(fn) {
        hooks.alert = fn;
      },
      chat(fn, options) {
        hooks.chat = fn;
        hooks.removed = options.removed;
      },
      song(fn) {
        hooks.song = fn;
        fn({});
      },
      position: (song) => song.positionMs,
    };
  }, settings);
  const types = { html: "text/html", css: "text/css", js: "text/javascript", woff2: "font/woff2" };
  await page.route("http://overlay.test/**", (route) => {
    const name = new URL(route.request().url()).pathname.slice(1);
    const file = files["files/" + name];
    return file
      ? route.fulfill({ body: Buffer.from(file), contentType: types[name.split(".").pop()] })
      : route.fulfill({ status: 404 });
  });
  await page.goto("http://overlay.test/index.html");
  return { page, problems, manifest };
}

for (const width of [375, 1280]) {
  for (const [locale, scheme] of [["en-US", "dark"], ["pt-BR", "light"]]) {
    test(`Studio designs, simulates and exports all seven overlays at ${width}px in ${locale}`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width, height: 900 }, locale, colorScheme: scheme });
      const page = await context.newPage();
      const problems = await watch(page);
      await page.goto("/studio/");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        locale === "pt-BR" ? "Estúdio de overlays" : "Overlay Studio",
      );
      await expect(page.locator("#st-save-cloud")).toBeHidden();
      await expect(page.locator("#studio-signin-callout")).toBeHidden();
      await expect(page.locator("#template-tabs button")).toHaveCount(7);

      const requests = [];
      page.on("request", (request) => {
        if (!request.url().startsWith("blob:")) requests.push(request.url());
      });
      for (const kind of KINDS) {
        await pick(page, kind);
        await expect(page.locator("#stage-render")).toHaveClass("ov ov-" + kind);
        await expect(page.locator("#source-size")).toContainText(SIZES[kind]);
        await expect(page.locator("#stage-size")).toContainText("1920 × 1080");
        for (const sample of SAMPLES) await page.locator(`[data-sim="${sample}"]`).click();
        await page.locator('[data-sim="clear"]').click();
        await expect(page.locator("#stage-companion")).toBeHidden();
        expect(await fits(page), kind).toBe(true);
      }
      expect(requests, "the simulator and tabs stay on this device").toEqual([]);

      for (const kind of KINDS) {
        await pick(page, kind);
        const files = await exportPackage(page);
        expect(Object.keys(files).sort()).toEqual([
          "actions.json",
          ...["index.html", "overlay.css", "overlay.js", ...FONT_FILES].map((name) => "files/" + name).sort(),
          "template.json",
        ]);
        expect(JSON.parse(strFromU8(files["template.json"])).format).toBe(1);
      }
      // Nothing is styled or scripted inline, before or after all of that.
      await expect(page.locator("[style]")).toHaveCount(0);
      await expect(page.locator("style, script:not([src]):not([type='application/ld+json'])")).toHaveCount(0);
      expect(problems).toEqual([]);
      await context.close();
    });
  }

  test(`Studio palette, simulator, prompt and suggestions at ${width}px`, async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      locale: "en-US",
      reducedMotion: "reduce",
      permissions: ["clipboard-read", "clipboard-write"],
    });
    const page = await context.newPage();
    const problems = await watch(page);
    await page.goto("/studio/");
    const swatch = (role) => page.locator(`.swatch[data-role="${role}"] .swatch-hex`);

    // Curated palettes, one undo, and a single role typed as hex.
    await expect(page.locator("#palette-name")).toHaveText("Show Poster");
    await page.getByRole("button", { name: "Sea Postcard" }).click();
    await expect(swatch("primary")).toHaveText("#F28B50");
    await expect(page.locator("#contrast-text")).toContainText("Contrast passes");
    await expect(page.locator("#contrast-text")).toHaveText(/\d+\.\d+:1/);
    await page.getByRole("button", { name: "Undo palette" }).click();
    await expect(swatch("primary")).toHaveText("#F0503A");
    await page.getByRole("button", { name: "Edit Text #1B1464" }).click();
    await page.getByLabel("Hex code").fill("#EEEEEE");
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(page.locator("#palette-name")).toHaveText("Custom");
    await expect(page.locator("#contrast-text")).toContainText("Low contrast");
    await page.locator("#contrast summary").click();
    await expect(page.locator("#contrast-list li").first()).toContainText("Text on Surface");
    await page.getByRole("button", { name: "Fix contrast" }).click();
    await expect(page.locator("#confirm-dialog")).toBeVisible();
    await page.locator("#confirm-ok").click();
    await expect(page.locator("#contrast-text")).toContainText("Contrast passes");

    // A local image: proposed first, applied only when asked, and bad files change nothing.
    const png = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 300;
      canvas.height = 200;
      const draw = canvas.getContext("2d");
      draw.fillStyle = "#101418";
      draw.fillRect(0, 0, 300, 200);
      draw.fillStyle = "#e11d48";
      draw.fillRect(0, 0, 120, 100);
      draw.fillStyle = "#2563eb";
      draw.fillRect(150, 100, 90, 80);
      return canvas.toDataURL("image/png").split(",")[1];
    });
    const before = await swatch("primary").textContent();
    const picture = { name: "logo.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") };
    await page.locator("#st-image").setInputFiles(picture);
    await expect(page.locator("#image-status")).toHaveText("Colors ready");
    await expect(swatch("primary")).toHaveText(before);
    const proposed = await page.locator('[data-proposal="primary"] .swatch-hex').textContent();
    await page.locator('[data-proposal="primary"]').click();
    await expect(swatch("primary")).toHaveText(proposed);
    await page.locator("#use-all").click();
    await expect(swatch("surface")).toHaveText(await page.locator('[data-proposal="surface"] .swatch-hex').textContent());
    for (const file of [
      { name: "broken.png", mimeType: "image/png", buffer: Buffer.from("not an image") },
      { name: "drawing.svg", mimeType: "image/svg+xml", buffer: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>") },
    ]) {
      await page.locator("#st-image").setInputFiles(file);
      await expect(page.locator("#image-status")).toContainText("Try PNG, JPEG or WebP");
      await expect(swatch("primary")).toHaveText(proposed);
    }

    // Samples: in place on their own design, a marked companion elsewhere, and filters are explained.
    await page.locator('[data-sim="tip"]').click();
    await expect(page.locator("#stage-companion")).toBeVisible();
    await expect(page.locator("#sample-tag")).toBeVisible();
    await expect(page.locator("#companion-render .ov-alert-amount")).toHaveText("$5.00");
    await expect(page.locator("#sim-status")).toHaveText("Jo tipped $5.00");
    await pick(page, "alert-card");
    await page.getByLabel("Show follows").uncheck();
    await page.locator('[data-sim="follow"]').click();
    await expect(page.locator("#sim-status")).toHaveText("Hidden by your alert settings");
    await page.locator('[data-sim="sub"]').click();
    await expect(page.locator("#stage-render .ov-alert-name")).toHaveText("Alex");
    await expect(page.locator("#stage-companion")).toBeHidden();
    await pick(page, "goal");
    for (let i = 0; i < 5; i++) await page.locator('[data-sim="goal"]').click();
    await expect(page.locator("#stage-render .ov-goal-count")).toContainText("100 / 100");
    await expect(page.locator("#sim-status")).toHaveText("Goal reached");
    await page.locator('[data-sim="clear"]').click();
    await expect(page.locator("#stage-render .ov-goal-count")).toContainText("68 / 100");
    await pick(page, "now-playing");
    await page.locator('[data-sim="song"]').click();
    await expect(page.locator("#stage-render .ov-song-title")).toHaveText("Soft Focus");

    // Portrait stage and frame, then the same simulator inside the maximized preview.
    await pick(page, "camera-frame");
    await page.locator('[data-orientation="portrait"]').click();
    await expect(page.locator("#stage-size")).toHaveText("Stage 1080 × 1920");
    await expect(page.locator("#source-size")).toHaveText("Source 360 × 640");
    await page.getByRole("button", { name: "Maximize preview" }).click();
    await expect(page.locator("#zoom-dialog #simulator")).toBeVisible();
    await expect(page.locator("#zoom-render")).toHaveClass("ov ov-camera-frame");
    await page.keyboard.press("Escape");
    await expect(page.locator("#simulator-slot #simulator")).toBeVisible();
    await expect(page.getByRole("button", { name: "Maximize preview" })).toBeFocused();

    // The prompt: copied, previewed, and offered for hand copying when the clipboard refuses.
    await page.getByRole("button", { name: "Copy MCP Prompt" }).click();
    await expect(page.locator("#studio-status")).toHaveText("Prompt copied");
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    const data = JSON.parse(copied.slice(copied.indexOf("\n{") + 1));
    expect(data.schema).toBe("streamerz.studio/1");
    expect(data.template).toBe("camera-frame");
    expect(data.stage).toEqual({ width: 1080, height: 1920 });
    await page.getByRole("button", { name: "Preview prompt" }).click();
    await expect(page.locator("#prompt-text")).toHaveValue(copied);
    await page.keyboard.press("Escape");
    await page.evaluate(() => {
      navigator.clipboard.writeText = () => Promise.reject(new Error("denied"));
    });
    await page.getByRole("button", { name: "Copy MCP Prompt" }).click();
    await expect(page.locator("#prompt-dialog")).toBeVisible();
    await expect(page.locator("#prompt-status")).toContainText("blocked the clipboard");
    await page.keyboard.press("Escape");

    // Companions take this palette; replacing an existing draft's colors is asked first.
    await page.getByRole("button", { name: "Herbarium" }).click();
    await page.getByText("Smart Suggestions").click();
    await expect(page.locator(".suggestion")).toHaveCount(2);
    await page.locator('[data-use="multi-chat"]').click();
    await expect(page.locator("#confirm-dialog")).toBeHidden();
    await expect(page.locator("#editor-heading")).toBeFocused();
    await expect(page.locator("#editor-heading")).toHaveText("Multi-Chat Box");
    await expect(swatch("primary")).toHaveText("#C4553B");
    await page.getByRole("button", { name: "Matinee" }).click();
    await page.locator('[data-use="camera-frame"]').click();
    await expect(page.locator("#confirm-text")).toHaveText("Replace its colors and orientation?");
    await page.locator('#confirm-dialog button[value="cancel"]').click();
    await expect(page.locator("#editor-heading")).toHaveText("Multi-Chat Box");
    await page.locator('[data-use="camera-frame"]').click();
    await page.locator("#confirm-ok").click();
    await expect(page.locator("#editor-heading")).toHaveText("Camera / Vertical Frame");
    await expect(swatch("primary")).toHaveText("#E5533D");

    // Drafts survive a reload, and a reset of edited fields asks first.
    await page.reload();
    await expect(page.locator("#editor-heading")).toHaveText("Camera / Vertical Frame");
    await expect(swatch("primary")).toHaveText("#E5533D");
    await page.getByRole("button", { name: "Reset template" }).click();
    await page.locator("#confirm-ok").click();
    await expect(swatch("primary")).toHaveText("#F0503A");
    await page.getByLabel("Name", { exact: true }).fill("");
    await page.locator("#st-export").click();
    await expect(page.getByLabel("Name", { exact: true })).toBeFocused();
    expect(await fits(page)).toBe(true);
    await expect(page.locator("[style]")).toHaveCount(0);
    expect(problems).toEqual([]);
    await context.close();
  });
}

test("the prompt says when it could not load, and works again after", async ({ page }) => {
  await page.route("**/studio-prompt*.js", (route) => route.abort());
  await page.goto("/studio/");
  await page.getByRole("button", { name: "Preview prompt" }).click();
  await expect(page.locator("#studio-status")).toHaveText("Could not complete the request. Try again.");
  await page.unroute("**/studio-prompt*.js");
  await page.getByRole("button", { name: "Preview prompt" }).click();
  await expect(page.locator("#prompt-text")).toHaveValue(/Streamerz/);
});

test("every exported overlay runs on its own page", async ({ browser }) => {
  const context = await browser.newContext({ locale: "en-US" });
  const studio = await context.newPage();
  await studio.goto("/studio/");
  const packages = {};
  for (const kind of KINDS) {
    await pick(studio, kind);
    packages[kind] = await exportPackage(studio);
  }
  await studio.close();
  const all = [];
  const open = async (kind) => {
    const overlay = await openOverlay(context, packages[kind]);
    all.push(overlay.problems);
    await expect(overlay.page.locator("#root")).toHaveClass("ov ov-" + kind);
    return overlay.page;
  };
  const transparent = (page) =>
    page.evaluate(() => [document.documentElement, document.body, document.getElementById("root")]
      .every((node) => getComputedStyle(node).backgroundColor === "rgba(0, 0, 0, 0)"));

  const clock = await open("clock");
  await expect(clock.locator(".ov-clock-time")).toHaveText(/\d{1,2}:\d{2}/);
  await expect(clock.locator(".ov-clock-label")).toHaveText("Local time");
  expect(await transparent(clock)).toBe(true);

  const goal = await open("goal");
  await expect(goal.locator(".ov-goal-count")).toHaveText("68 / 100 subs (68%)");

  const song = await open("now-playing");
  await expect(song.locator(".ov-song-title")).toHaveText("Midnight Signal");
  await song.evaluate(() => window.hooks.song({ title: "<b>Real</b>", artist: "Band", playing: false, durationMs: 100, positionMs: 50 }));
  await expect(song.locator(".ov-song-title")).toHaveText("<b>Real</b>");
  await expect(song.locator("progress")).toHaveJSProperty("value", 0.5);

  const soon = await open("starting-soon");
  await expect(soon.locator(".ov-countdown")).toHaveText(/0[45]:\d{2}/);
  await expect(soon.locator(".ov-countdown")).toHaveText("04:58", { timeout: 5000 });

  const alerts = await open("alert-card");
  await expect(alerts.locator(".ov-alert")).toHaveCount(0);
  expect(await transparent(alerts)).toBe(true);
  await alerts.evaluate(() => window.hooks.alert({ kind: "raid", user: "R", event: "raided" }));
  await expect(alerts.locator(".ov-alert")).toHaveCount(0);
  await alerts.evaluate(() => window.hooks.alert({ kind: "follow", user: "Sam", event: "followed" }));
  await alerts.evaluate(() =>
    window.hooks.alert({ kind: "donation", user: "Jo", event: "donated", args: { tipAmount: 7.5, tipCurrency: "USD" } }),
  );
  await expect(alerts.locator(".ov-alert")).toHaveCount(1);
  await expect(alerts.locator(".ov-alert-name")).toHaveText("Jo");
  await expect(alerts.locator(".ov-alert-amount")).toHaveText("$7.50");
  await alerts.evaluate(() =>
    window.hooks.alert({ kind: "superchat", user: "Yu", event: "sent", args: { amount: "$10.00", microAmount: 10000000 } }),
  );
  await expect(alerts.locator(".ov-alert-amount")).toHaveText("$10.00");
  await expect(alerts.locator(".ov-alert")).toHaveCount(0, { timeout: 8000 });

  const chat = await open("multi-chat");
  await chat.evaluate(() => {
    for (let i = 1; i <= 9; i++) {
      window.hooks.chat({ platform: i % 2 ? "twitch" : "kick", user: "u" + i, userId: "id" + i, msgId: "m" + i, text: "message " + i });
    }
  });
  const lines = chat.locator(".ov-line");
  await expect(lines).toHaveCount(6);
  await expect(lines.last()).toContainText("message 9");
  await chat.evaluate(() => window.hooks.removed({ platform: "twitch", msgId: "m9", userId: "" }));
  await expect(chat.getByText("message 9")).toHaveCount(0);
  await chat.evaluate(() => window.hooks.removed({ platform: "kick", msgId: "", userId: "" }));
  await expect(lines.filter({ hasText: "Kick" })).toHaveCount(0);
  await expect(lines.first()).toContainText("Twitch");

  const frame = await open("camera-frame");
  await expect(frame.locator(".ov-frame")).toHaveCSS("border-top-width", "6px");
  await expect(frame.locator(".ov-frame")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  expect(await transparent(frame)).toBe(true);

  expect(all.flat()).toEqual([]);
  await context.close();
});
