import test from "node:test";
import assert from "node:assert/strict";
import { unzipSync, strFromU8 } from "fflate";
import { TEMPLATE_DEFAULTS, buildManifest, createDraft, packageOverlay } from "../src/lib/templates.js";

const EXPECTED_ICONS = {
  clock: "lucide:clock",
  goal: "lucide:target",
  "now-playing": "lucide:music",
  "starting-soon": "lucide:timer",
};

test("all Overlay Studio templates export valid Streamerz format-1 .streamerz archives", () => {
  for (const kind of Object.keys(TEMPLATE_DEFAULTS)) {
    const draft = createDraft(kind);
    const bytes = packageOverlay(draft);
    assert.ok(bytes instanceof Uint8Array && bytes.byteLength > 200, `empty archive for ${kind}`);

    const entries = unzipSync(bytes);
    assert.deepEqual(Object.keys(entries).sort(), [
      "actions.json",
      "files/index.html",
      "template.json",
    ]);

    const manifest = JSON.parse(strFromU8(entries["template.json"]));
    assert.equal(manifest.format, 1);
    assert.equal(manifest.name, draft.title);
    assert.ok(Array.isArray(manifest.meta.variables) && manifest.meta.variables.length >= 4);
    assert.equal(manifest.meta.files[0].name, "index.html");
    assert.equal(manifest.meta.template.pages[0].file, "index.html");
    assert.equal(manifest.meta.template.icon, EXPECTED_ICONS[kind]);
    assert.equal(manifest.meta.template.category, "overlays");
    assert.equal(Object.hasOwn(manifest.meta.template, "hideActions"), false);

    const actions = JSON.parse(strFromU8(entries["actions.json"]));
    assert.deepEqual(actions, { data: { actions: [], commands: [], timers: [] } });

    const html = strFromU8(entries["files/index.html"]);
    assert.match(html, /streamerz\.onSettings/);
  }
});

test("buildManifest supports optional icon, category and hideActions metadata", () => {
  const withActions = buildManifest({
    ...createDraft("clock"),
    icon: "lucide:sparkles",
    category: "alerts",
    actions: [{ id: "a1", name: "Ping" }],
  });
  assert.equal(withActions.meta.template.icon, "lucide:sparkles");
  assert.equal(withActions.meta.template.category, "alerts");
  assert.equal(withActions.meta.template.hideActions, true);

  const explicitShow = buildManifest({
    ...createDraft("goal"),
    actions: [{ id: "a2", name: "Increment" }],
    hideActions: false,
  });
  assert.equal(Object.hasOwn(explicitShow.meta.template, "hideActions"), false);
});
