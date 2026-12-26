// How every overlay the website packs is drawn.
//
// renderOverlay is copied into the package with Function#toString: it must be
// self-contained (no imports, nothing from module scope).

/**
 * Draws one design into `root` and returns the CSS variables that depend on its settings.
 * `settings` is the overlay's settings, `data` what is happening now.
 */
export function renderOverlay(root, kind, settings, data, icons) {
  const doc = root.ownerDocument;
  const el = (tag, className, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) {
      node.textContent = text;
      node.title = text;
    }
    return node;
  };
  const icon = (name, size) => {
    const ns = "http://www.w3.org/2000/svg";
    const svg = doc.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", size);
    svg.setAttribute("height", size);
    svg.setAttribute("aria-hidden", "true");
    for (const [tag, attrs] of icons[name] || []) {
      const child = doc.createElementNS(ns, tag);
      for (const key of Object.keys(attrs)) child.setAttribute(key, attrs[key]);
      svg.append(child);
    }
    return svg;
  };
  const progress = (value, max, label) => {
    const bar = el("progress");
    bar.max = max;
    bar.value = value;
    bar.setAttribute("aria-label", label);
    return bar;
  };
  const panel = (...children) => {
    const node = el("div", "ov-panel");
    node.append(...children);
    return node;
  };
  const number = (value, fallback) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
  const vars = {};
  root.className = "ov ov-" + kind;
  root.dataset.style = settings.preset || "poster";

  if (kind === "clock") {
    const hours12 = settings.hours12 ?? settings.format === "12 hours";
    const time = (data.now || new Date()).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: settings.seconds ? "2-digit" : undefined,
      hour12: Boolean(hours12),
    });
    vars["--ov-size"] = number(settings.size, 64) + "px";
    vars["--ov-chars"] = String(Math.round(time.length * 60) / 100);
    const label = el("div", "ov-clock-label", settings.label || "");
    label.hidden = !settings.label;
    root.replaceChildren(panel(label, el("div", "ov-clock-time", time)));
  } else if (kind === "goal") {
    const target = Math.max(1, number(settings.target, 100));
    const current = Math.max(0, number(data.current ?? settings.current, 0));
    const done = Math.min(100, Math.round((current / target) * 100));
    const row = el("div", "ov-row");
    const count =
      current + " / " + target + (settings.unit ? " " + settings.unit : "") + (settings.showPercent ? " (" + done + "%)" : "");
    row.append(el("span", "ov-goal-title", settings.label || ""), el("span", "ov-goal-count", count));
    root.replaceChildren(panel(row, progress(Math.min(current, target), target, settings.label || count)));
  } else if (kind === "now-playing") {
    const title = data.title || settings.sampleTrack || "";
    const artist = data.title ? data.artist || "" : settings.sampleArtist || "";
    const art = el("div", "ov-art");
    if (data.cover) {
      const image = el("img");
      image.alt = "";
      image.src = data.cover;
      art.append(image);
    } else art.append(icon("music", 34));
    const words = el("div", "ov-song");
    words.append(el("div", "ov-song-title", title), el("div", "ov-song-artist", artist));
    if (settings.showProgress !== false) words.append(progress(number(data.progress, 0.42), 1, title));
    root.replaceChildren(panel(art, words));
  } else if (kind === "starting-soon") {
    const remaining = Math.max(0, number(data.remaining, number(settings.minutes, 5) * 60));
    const clock =
      String(Math.floor(remaining / 60)).padStart(2, "0") + ":" + String(Math.floor(remaining % 60)).padStart(2, "0");
    const sheet = el("div", "ov-sheet");
    sheet.append(
      el("div", "ov-headline", settings.headline || ""),
      el("div", "ov-subtext", settings.subtext || ""),
      el("div", "ov-countdown", clock),
    );
    root.replaceChildren(sheet);
  }
  return vars;
}
