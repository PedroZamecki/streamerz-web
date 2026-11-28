import test from "node:test";
import assert from "node:assert/strict";
import { unzipSync, strFromU8 } from "fflate";
import { TEMPLATE_DEFAULTS, createDraft, packageOverlay } from "../src/lib/templates.js";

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

    const actions = JSON.parse(strFromU8(entries["actions.json"]));
    assert.deepEqual(actions, { actions: [], commands: [], timers: [] });

    const html = strFromU8(entries["files/index.html"]);
    assert.match(html, /streamerz\.onSettings/);
  }
});
