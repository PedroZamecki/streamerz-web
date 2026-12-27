// Photographs every overlay that comes with Streamerz into public/images/overlays, for the Marketplace page.
// Run it next to a development instance (STREAMERZ_DEV=1) with an empty config, on the port given:
//   node dev/overlay-pictures.mjs 8095
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";
import { SETS, SET_CAMERAS } from "../src/lib/sets.js";

const port = Number(process.argv[2] ?? 8095);
const only = process.argv[3];
const http = port - 600;
const out = path.resolve("public/images/overlays");
const scratch = await mkdtemp(path.join(tmpdir(), "overlay-pictures-"));
await mkdir(path.join(out, "keys"), { recursive: true });

// Size of the source, how many times Test is pressed, how long to wait after, and between two presses.
const SHOTS = {
  "ad": [620, 200], "alert-box": [820, 520], "alerts": [560, 600, 4], "chat": [520, 420, 5], "chat-aloud": [640, 240],
  "chat-dock": [360, 420, 6], "clock": [460, 200], "control-dock": [380, 420], "countdown-to": [620, 260], "credits": [700, 620, 1, 9000],
  "danmaku": [1100, 560, 4, 1800, 900], "emote-wall": [700, 420, 4, 1500, 1500], "goal": [820, 180], "now-playing": [760, 220], "poll": [640, 460],
  "scene-banner": [760, 240], "song-queue": [640, 360], "sound-board": [380, 360], "starting-soon": [1280, 720], "studio": [720, 220],
  "subathon": [720, 300], "tiktok-gifts": [520, 300, 3], "top-gifters": [560, 420], "viewers": [860, 160], "wheel": [560, 640, 1, 7500],
};
// Settings that only make sense with a value of one's own.
const VALUES = {
  "countdown-to": { target: Date.now() + 42 * 60000 },
  "goal": { current: 32 },
};
const LAYERS = ["background", "camera", "frame", "chat", "labels"];

const socket = new WebSocket(`ws://127.0.0.1:${port}/`);
await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
let count = 0;
const waiting = new Map();
socket.onmessage = ({ data }) => { const answer = JSON.parse(data); waiting.get(answer.id)?.(answer); waiting.delete(answer.id); };
const ask = (request) => new Promise((resolve) => { const id = "p" + ++count; waiting.set(id, resolve); socket.send(JSON.stringify({ ...request, id })); });
const table = async (domain) => (await ask({ request: "StreamerzCoreView", domain })).tables[0].rows;
const act = (domain, action, itemId) => ask({ request: "StreamerzCoreAction", domain, action, itemId });

await ask({ request: "StreamerzSave", what: "server_http", item: { autoStart: true, address: "127.0.0.1", port: http } });
const examples = await table("overlay_examples");
for (const { id, cells } of examples) if (cells[2] !== "Added") await act("overlay_examples", "add_example", id);
for (const platform of ["twitch", "kick", "youtube", "tiktok"]) await ask({ request: "SimulateChatConnection", platform, connected: true });
const pages = await table("overlays");

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
async function open(name, file, width, height, scale) {
  const row = pages.find(({ cells }) => cells[1] === name && (file ? cells[5].endsWith(`/${file}.html`) : true));
  if (!row) throw new Error(`${name} ${file ?? ""} isn't on the Overlays page`);
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  page.on("pageerror", (error) => console.log(name, String(error)));
  await page.goto(row.cells[5]);
  await page.waitForFunction(() => window.streamerz);
  await page.waitForTimeout(1200);
  return { page, id: row.id };
}
const picture = async (page, name) => {
  const file = path.join(scratch, name + ".png");
  await page.screenshot({ path: file, omitBackground: true });
  await page.close();
  return file;
};

async function widget(slug, name) {
  const [width, height, times = 1, wait = 1500, between = 250] = SHOTS[slug];
  if (VALUES[slug]) await ask({ request: "StreamerzSetGroupVariables", group: name, values: VALUES[slug] });
  const { page, id } = await open(name, slug === "studio" ? "alerts" : undefined, width, height, 2);
  for (let i = 0; i < times; i += 1) { await act("overlays", "test", id); await page.waitForTimeout(between); }
  if (slug === "viewers") await ask({ request: "StreamerzOverlayPublish", topic: "viewers", value: { total: 312, twitch: 184, youtube: 71, kick: 57 } });
  // Its voice needs one installed; the caption is what a picture can show.
  if (slug === "chat-aloud") await page.evaluate(() => { caption.textContent = "noodle: good evening chat!"; caption.hidden = false; });
  await page.waitForTimeout(wait);
  const file = await picture(page, slug);
  execFileSync("magick", [file, "-trim", "+repage", "-resize", "720x560>", "-quality", "82", path.join(out, slug + ".webp")]);
}

// A set is shown as its Chatting scene: the pages over each other, as OBS has them.
async function set(slug, name) {
  const layers = [];
  for (const layer of LAYERS) {
    if (layer === "camera") {
      const { x, y, w, h } = JSON.parse(await readFile(`public/sets/${slug.replace("theme-", "")}/scenes.json`, "utf8").catch(() => '{"scenes":[]}'))
        .scenes.find(({ name: scene }) => scene === "Just Chatting")?.camera ?? { x: 76, y: 148, w: 1248, h: 702 };
      const at = (n) => (n < 0 ? String(n) : `+${n}`);
      layers.push("(", `public/images/cameras/${SET_CAMERAS[slug.replace("theme-", "")]}.webp`, "-resize", `${w}x${h}!`, "-repage", `${at(x)}${at(y)}`, ")");
      continue;
    }
    const { page, id } = await open(name, layer, 1920, 1080, 1);
    if (layer === "chat") for (let i = 0; i < 5; i += 1) { await act("overlays", "test", id); await page.waitForTimeout(200); }
    await page.waitForTimeout(1200);
    layers.push(await picture(page, `${slug}-${layer}`));
  }
  execFileSync("magick", ["-size", "1920x1080", "xc:#0c0838", ...layers, "-flatten", "-resize", "960x540", "-quality", "82", path.join(out, slug + ".webp")]);
  // The sets of the home page are small keys there.
  if (!SETS.some((one) => "theme-" + one.slug === slug)) return;
  execFileSync("magick", [path.join(out, slug + ".webp"), "-resize", "344x194", "-quality", "86", path.join(out, "keys", slug + ".webp")]);
}

const work = examples.filter(({ id }) => !only || only.split(",").includes(id));
await Promise.all(Array.from({ length: 4 }, async () => {
  while (work.length) {
    const { id, cells } = work.shift();
    try {
      await (id.startsWith("theme-") ? set(id, cells[0]) : widget(id, cells[0]));
      console.log("ok", id);
    } catch (error) { console.log("FAILED", id, error.message); }
  }
}));
await browser.close();
socket.close();
