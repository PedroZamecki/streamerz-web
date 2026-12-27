import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { unzipSync, strFromU8 } from "fflate";
import { FONT_FILES, packageOverlay } from "../src/lib/templates.js";
import { KINDS, PALETTE_KEYS, ROLES, TITLES, normalizeConfig } from "../src/lib/overlay-model.js";

const EXPECTED = {
  clock: { icon: "lucide:clock", size: [460, 180] },
  goal: { icon: "lucide:target", size: [520, 140] },
  "now-playing": { icon: "lucide:music", size: [460, 120] },
  "starting-soon": { icon: "lucide:timer", size: [1920, 1080] },
};

const fonts = Object.fromEntries(FONT_FILES.map((name) => [name, new Uint8Array(readFileSync("public/studio-fonts/" + name))]));
const design = (template_kind, extra = {}) => ({ id: "11111111-2222-4333-8444-555555555555", template_kind, title: TITLES[template_kind], config: {}, ...extra });
const archive = (item) => {
  const entries = unzipSync(packageOverlay(item, fonts));
  const read = (name) => strFromU8(entries[name]);
  return { entries, read, manifest: JSON.parse(read("template.json")) };
};

test("every saved kind is packed as a valid format-1 .streamerz file", () => {
  assert.deepEqual(KINDS, Object.keys(EXPECTED));
  for (const kind of KINDS) {
    const item = design(kind);
    const { entries, read, manifest } = archive(item);
    assert.deepEqual(Object.keys(entries).sort(), [
      "actions.json",
      ...["index.html", "overlay.css", "overlay.js", ...FONT_FILES].map((name) => "files/" + name).sort(),
      "template.json",
    ]);

    assert.equal(manifest.format, 1);
    assert.equal(manifest.name, item.title);
    assert.deepEqual(manifest.meta.files.map((file) => file.name), ["index.html", "overlay.css", "overlay.js", ...FONT_FILES]);
    const { template, variables } = manifest.meta;
    assert.equal(template.id, "streamerz.web." + item.id);
    assert.equal(template.icon, EXPECTED[kind].icon);
    assert.equal(template.category, "overlays");
    assert.deepEqual([template.pages[0].width, template.pages[0].height], EXPECTED[kind].size);
    assert.deepEqual(template.requires, kind === "now-playing" ? ["spotify"] : undefined);
    const config = normalizeConfig(kind);
    for (const role of ROLES) {
      const variable = variables.find((one) => one.name === PALETTE_KEYS[role]);
      assert.equal(variable.kind, "color");
      assert.equal(variable.default, config[PALETTE_KEYS[role]]);
    }

    assert.deepEqual(JSON.parse(read("actions.json")), { data: { actions: [], commands: [], timers: [] } });

    const html = read("files/index.html");
    assert.match(html, /<link rel="stylesheet" href="overlay\.css">/);
    assert.match(html, /<script src="overlay\.js"><\/script>/);
    assert.doesNotMatch(html, /style=|<style|<script>/);
    const script = read("files/overlay.js");
    assert.match(script, /streamerz\.onSettings/);
    // The copied functions must stand on their own.
    assert.doesNotThrow(() => new Function(script));
    assert.match(read("files/overlay.css"), /--ov-primary:#F0503A;/);
  }
});

test("user text travels as settings, never as page markup or script", () => {
  const title = '</script><img src=x onerror="alert(1)">';
  for (const kind of KINDS) {
    const { read, manifest } = archive(design(kind, { title, config: { label: title, headline: title } }));
    for (const file of ["files/index.html", "files/overlay.js", "files/overlay.css"]) {
      assert.doesNotMatch(read(file), /onerror/, `${kind} ${file}`);
    }
    assert.equal(manifest.name, title);
  }
});

test("a tall starting screen keeps its shape", () => {
  const [page] = archive(design("starting-soon", { config: { orientation: "portrait" } })).manifest.meta.template.pages;
  assert.deepEqual([page.width, page.height], [1080, 1920]);
});

test("settings are validated and unknown kinds are refused", () => {
  const clock = normalizeConfig("clock", { size: 999, preset: "evil", color: "red", seconds: "yes" });
  assert.equal(clock.size, 128);
  assert.equal(clock.preset, "poster");
  assert.equal(clock.paletteText, "#1B1464");
  assert.equal(clock.seconds, false);
  assert.equal(normalizeConfig("goal", { current: -4, target: 0 }).target, 1);
  assert.equal(normalizeConfig("clock", { label: "x".repeat(90) }).label.length, 60);
  for (const call of [() => normalizeConfig("weather"), () => packageOverlay(design("weather"), fonts)]) {
    assert.throws(call, /Unknown overlay kind: weather/);
  }
});

test("styles from before the six become the nearest one", () => {
  for (const [old, now] of [["glass", "poster"], ["broadcast", "poster"], ["neon", "arcade"], ["minimal", "film"]]) {
    assert.equal(normalizeConfig("clock", { preset: old }).preset, now);
  }
});

test("colors from before the five roles become roles, and their names stay derived", () => {
  const clock = normalizeConfig("clock", { color: "#111111", accent: "#222222" });
  assert.deepEqual([clock.paletteText, clock.paletteAccent, clock.palettePrimary], ["#111111", "#222222", "#F0503A"]);
  const goal = normalizeConfig("goal", { accent: "#333333", secondary: "#444444" });
  assert.deepEqual([goal.palettePrimary, goal.paletteAccent], ["#333333", "#444444"]);
  const song = normalizeConfig("now-playing", { accent: "#555555" });
  assert.equal(song.paletteAccent, "#555555");
  const edited = normalizeConfig("goal", { ...goal, palettePrimary: "#666666" });
  assert.equal(edited.accent, "#666666");
  assert.equal(edited.orientation, "landscape");
});
