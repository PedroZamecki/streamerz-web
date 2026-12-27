import assert from "node:assert/strict";
import test from "node:test";
import { isScrolling, markScrollForTest, whenScrollSettles } from "../src/lib/idle-mount.js";

test("whenScrollSettles runs immediately on desktop and waits for scroll quiet on phones", async () => {
  let desktopCalls = 0;
  whenScrollSettles(() => { desktopCalls += 1; }, 80, false);
  assert.equal(desktopCalls, 1, "desktop mounts eagerly");

  // Simulate active scrolling on a phone: callback must wait until scrolling pauses.
  let phoneCalls = 0;
  markScrollForTest(performance.now());
  assert.equal(isScrolling(120), true);
  const cancel = whenScrollSettles(() => { phoneCalls += 1; }, 80, true);
  await new Promise((r) => setTimeout(r, 40));
  markScrollForTest(performance.now());
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(phoneCalls, 0, "does not mount while scroll is still active");
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(phoneCalls, 1, "mounts once scroll settles");
  cancel();

  // Cancelling prevents mounting after leaving the viewport.
  let cancelledCalls = 0;
  const stop = whenScrollSettles(() => { cancelledCalls += 1; }, 50, true);
  stop();
  await new Promise((r) => setTimeout(r, 90));
  assert.equal(cancelledCalls, 0, "cancelled mount never fires");
});
