import assert from "node:assert/strict";
import test from "node:test";
import { waitAllReady, waitFrame, waitImage, withTimeout } from "../src/lib/preload.js";

test("withTimeout resolves when the task completes and bounds stalled tasks", async () => {
  let resolved = false;
  await withTimeout(new Promise((r) => setTimeout(() => { resolved = true; r(); }, 20)), 200);
  assert.equal(resolved, true);

  const t0 = performance.now();
  await withTimeout(new Promise(() => {}), 50);
  assert.ok(performance.now() - t0 >= 40, "waited for timeout");
  assert.ok(performance.now() - t0 < 250, "did not hang forever");
});

test("waitFrame waits for iframe load, fonts and images, and recovers on failure or timeout", async () => {
  const listeners = new Map();
  let fontsDone = false;
  let imgDone = false;
  const fakeImg = {
    complete: false,
    addEventListener(type, fn) {
      if (type === "load") setTimeout(() => { imgDone = true; fn(); }, 15);
    },
    decode() { return Promise.resolve(); },
  };
  const fakeFrame = {
    contentDocument: {
      readyState: "loading",
      fonts: { ready: new Promise((r) => setTimeout(() => { fontsDone = true; r(); }, 20)) },
      images: [fakeImg],
    },
    contentWindow: { location: { href: "https://example.test/sets/arcana/frame" } },
    addEventListener(type, fn) { listeners.set(type, fn); },
  };

  const pending = waitFrame(fakeFrame, 400);
  setTimeout(() => {
    fakeFrame.contentDocument.readyState = "complete";
    listeners.get("load")?.();
  }, 10);
  await pending;
  assert.equal(fontsDone, true, "waited for document fonts");
  assert.equal(imgDone, true, "waited for embedded images");

  // A stalled iframe never hangs waitAllReady beyond the timeout.
  const stalled = { addEventListener() {} };
  const t0 = performance.now();
  await waitAllReady([waitFrame(stalled, 60), waitImage({ complete: false, addEventListener() {} }, 60)], 60);
  assert.ok(performance.now() - t0 < 250, "bounded stalled assets cleanly");
});
