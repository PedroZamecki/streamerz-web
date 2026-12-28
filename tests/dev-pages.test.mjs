import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { publicPage } from "../dev/pages-plugin.mjs";

const root = fileURLToPath(new URL("../public", import.meta.url));

test("the dev server finds the preview pages at the addresses the site uses", () => {
  assert.deepEqual(publicPage(root, "/sets/naturalist/chat"), { url: "/sets/naturalist/chat.html" });
  assert.deepEqual(publicPage(root, "/sets/studio/?style=League"), { url: "/sets/studio/index.html?style=League" });
  assert.deepEqual(publicPage(root, "/sets/studio?style=League"), { location: "/sets/studio/?style=League" });
  for (const other of ["/", "/guides/", "/sets/naturalist/settings.json", "/sets/naturalist/gone", "/../package"]) {
    assert.equal(publicPage(root, other), null, other);
  }
});
