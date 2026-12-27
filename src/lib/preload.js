// Waits for overlay iframes, their fonts, and images to load before revealing a preview all at once.
// Always bounded by a time limit so a single slow or failed asset never leaves a preview blank.

const DEFAULT_TIMEOUT = 3500;

export function withTimeout(promise, ms = DEFAULT_TIMEOUT) {
  let timer = 0;
  return Promise.race([
    Promise.resolve(promise).catch(() => {}),
    new Promise((resolve) => { timer = setTimeout(resolve, ms); }),
  ]).finally(() => clearTimeout(timer));
}

export function waitImage(source, ms = DEFAULT_TIMEOUT) {
  if (!source) return Promise.resolve();
  const img = typeof source === "string" ? Object.assign(new Image(), { src: source }) : source;
  const done = () => (typeof img.decode === "function" ? img.decode().catch(() => {}) : Promise.resolve());
  if (img.complete) return withTimeout(done(), ms);
  return withTimeout(
    new Promise((resolve) => {
      const finish = () => { done().finally(resolve); };
      img.addEventListener("load", finish, { once: true });
      img.addEventListener("error", resolve, { once: true });
    }),
    ms,
  );
}

function twoFrames(win) {
  const raf = win?.requestAnimationFrame ?? globalThis.requestAnimationFrame;
  if (typeof raf !== "function") return Promise.resolve();
  return new Promise((resolve) => raf(() => raf(resolve)));
}

export function waitFrame(frame, ms = DEFAULT_TIMEOUT) {
  if (!frame) return Promise.resolve();
  const loaded = new Promise((resolve) => {
    try {
      if (frame.contentDocument?.readyState === "complete" && frame.contentWindow?.location?.href !== "about:blank") {
        return resolve();
      }
    } catch {}
    frame.addEventListener("load", resolve, { once: true });
    frame.addEventListener("error", resolve, { once: true });
  });

  const settle = loaded.then(async () => {
    try {
      const doc = frame.contentDocument;
      if (!doc) return;
      const waits = [];
      if (doc.fonts?.ready) waits.push(doc.fonts.ready.catch(() => {}));
      for (const img of [...(doc.images ?? [])]) waits.push(waitImage(img, ms));
      await Promise.allSettled(waits);
      await twoFrames(frame.contentWindow);
    } catch {}
  });

  return withTimeout(settle, ms);
}

export function waitAllReady(tasks, ms = DEFAULT_TIMEOUT) {
  return withTimeout(Promise.allSettled(tasks), ms);
}
