// Defers heavy live iframe mounting on phones until scrolling pauses, so fast/slow scrolling stays silky smooth.
// Desktop viewports mount eagerly; user taps/clicks always mount immediately.

let lastScrollAt = -1e9;
let installed = false;

export function isPhoneViewport() {
  if (typeof globalThis.innerWidth !== "number") return false;
  return globalThis.innerWidth < 768 || Boolean(globalThis.matchMedia?.("(pointer: coarse)")?.matches);
}

function ensureListener() {
  if (installed || typeof addEventListener !== "function") return;
  installed = true;
  addEventListener("scroll", () => { lastScrollAt = performance.now(); }, { passive: true });
}

export function markScrollForTest(at = performance.now()) {
  lastScrollAt = at;
}

export function isScrolling(quietMs = 240) {
  ensureListener();
  return performance.now() - lastScrollAt < quietMs;
}

/** Calls `fn` once scrolling has settled for `quietMs` on phones (or immediately on desktop). Returns a cancel function. */
export function whenScrollSettles(fn, quietMs = 420, phone = isPhoneViewport()) {
  ensureListener();
  let timer = 0;
  let cancelled = false;
  if (!phone) {
    fn();
    return () => { cancelled = true; };
  }
  const check = () => {
    timer = 0;
    if (cancelled) return;
    const elapsed = performance.now() - lastScrollAt;
    if (elapsed >= quietMs) {
      fn();
    } else {
      timer = setTimeout(check, Math.max(24, quietMs - elapsed + 16));
    }
  };
  timer = setTimeout(check, quietMs);
  return () => {
    cancelled = true;
    clearTimeout(timer);
    timer = 0;
  };
}
