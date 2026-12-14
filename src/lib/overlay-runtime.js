// How every Studio design is drawn. The Studio preview and the exported browser source use the same
// CSS and the same render function, so what is designed is what OBS shows.
//
// renderOverlay and bootOverlay are copied into the package with Function#toString: each one must be
// self-contained (no imports, nothing from module scope).
import { GLASS_OPACITY, GLOW_OPACITY } from "./palette.js";

const percent = (value) => Math.round(value * 100) + "%";

export const OVERLAY_CSS = `.ov {
  box-sizing: border-box;
  inline-size: 100%;
  block-size: 100%;
  position: relative;
  overflow: hidden;
  container-type: size;
  display: grid;
  color: var(--ov-text, #fafafa);
  font-family: system-ui, -apple-system, sans-serif;
  line-height: 1.25;
  text-align: start;
  letter-spacing: normal;
}
.ov *, .ov *::before, .ov *::after { box-sizing: border-box; margin: 0; }
.ov [hidden] { display: none; }
.ov svg { fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; flex-shrink: 0; }
.ov-panel {
  inline-size: 100%;
  block-size: 100%;
  min-inline-size: 0;
  min-block-size: 0;
  overflow: hidden;
  border-radius: 18px;
  background: color-mix(in srgb, var(--ov-surface, #27272a) ${percent(GLASS_OPACITY)}, transparent);
  border: 1px solid color-mix(in srgb, var(--ov-text, #fafafa) 20%, transparent);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.18);
  backdrop-filter: blur(16px) saturate(160%);
}
.ov[data-style="neon"] .ov-panel { background: var(--ov-background, #101012); border: 2px solid var(--ov-primary, #a78bfa); box-shadow: inset 0 0 24px color-mix(in srgb, var(--ov-primary, #a78bfa) 30%, transparent); }
.ov[data-style="broadcast"] .ov-panel { background: var(--ov-background, #101012); border: 0; border-inline-start: 6px solid var(--ov-primary, #a78bfa); border-radius: 10px; backdrop-filter: none; box-shadow: none; }
.ov[data-style="minimal"] .ov-panel { background: transparent; border: 0; box-shadow: none; backdrop-filter: none; text-shadow: 0 2px 10px rgb(0 0 0 / 0.8); }

.ov-clock .ov-panel { display: grid; align-content: center; justify-items: center; gap: 6px; padding: 14px 24px; }
.ov-clock-label { max-inline-size: 100%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: var(--ov-accent, #22d3ee); font-size: 16px; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; }
.ov-clock-time { font-size: min(var(--ov-size, 64px), calc(400px / var(--ov-chars, 3.4))); font-weight: 780; line-height: 1; letter-spacing: -0.04em; font-variant-numeric: tabular-nums; white-space: nowrap; }

.ov-goal .ov-panel { display: grid; align-content: center; gap: 14px; padding: 18px 24px; }
.ov-row { display: flex; justify-content: space-between; align-items: baseline; gap: 14px; font-weight: 700; }
.ov-goal-title { min-inline-size: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 22px; }
.ov-goal-count { white-space: nowrap; font-size: 18px; font-variant-numeric: tabular-nums; }
.ov progress { appearance: none; inline-size: 100%; block-size: 18px; border: 0; border-radius: 999px; overflow: hidden; background: var(--ov-surface, #27272a); }
.ov progress::-webkit-progress-bar { background: var(--ov-surface, #27272a); border-radius: 999px; box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ov-text, #fafafa) 45%, transparent); }
.ov progress::-webkit-progress-value { background: linear-gradient(90deg, var(--ov-primary, #a78bfa), var(--ov-accent, #22d3ee)); border-radius: 999px; }
.ov progress::-moz-progress-bar { background: linear-gradient(90deg, var(--ov-primary, #a78bfa), var(--ov-accent, #22d3ee)); border-radius: 999px; }

.ov-now-playing .ov-panel { display: flex; align-items: center; gap: 16px; padding: 14px 18px; }
.ov-art { inline-size: 72px; block-size: 72px; border-radius: 12px; display: grid; place-items: center; overflow: hidden; flex-shrink: 0; background: var(--ov-primary, #a78bfa); color: var(--ov-background, #101012); }
.ov-art img { inline-size: 100%; block-size: 100%; object-fit: cover; }
.ov-song { flex: 1; min-inline-size: 0; display: grid; gap: 4px; }
.ov-song-title, .ov-song-artist { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.ov-song-title { font-size: 22px; font-weight: 700; }
.ov-song-artist { font-size: 17px; }
.ov .ov-song progress { block-size: 7px; margin-block-start: 6px; }
.ov .ov-song progress::-webkit-progress-value { background: var(--ov-accent, #22d3ee); }
.ov .ov-song progress::-moz-progress-bar { background: var(--ov-accent, #22d3ee); }

.ov-starting-soon { align-content: center; justify-items: center; text-align: center; padding: 8cqmin; gap: 2.5cqmin; background: radial-gradient(circle at 50% 0, color-mix(in srgb, var(--ov-primary, #a78bfa) ${percent(GLOW_OPACITY)}, transparent), transparent 70%), var(--ov-background, #101012); }
.ov-headline { max-inline-size: 100%; font-size: 7.5cqmin; font-weight: 800; letter-spacing: -0.03em; overflow-wrap: anywhere; }
.ov-subtext { max-inline-size: 100%; font-size: 3.2cqmin; overflow-wrap: anywhere; }
.ov-countdown { font-size: 16cqmin; font-weight: 800; font-variant-numeric: tabular-nums; letter-spacing: -0.04em; color: var(--ov-accent, #22d3ee); }

.ov-alert-card { align-content: center; }
.ov-alert { inline-size: 100%; block-size: 100%; display: flex; align-items: center; gap: 22px; padding: 22px 28px; background: var(--ov-surface, #27272a); border: 1px solid color-mix(in srgb, var(--ov-text, #fafafa) 22%, transparent); border-radius: 22px; border-block-end: 5px solid var(--ov-primary, #a78bfa); box-shadow: 0 10px 28px rgb(0 0 0 / 0.35); }
.ov-alert > svg { color: var(--ov-primary, #a78bfa); }
.ov-alert-words { flex: 1; min-inline-size: 0; display: grid; gap: 4px; }
.ov-alert-name { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 38px; font-weight: 800; }
.ov-alert-event { font-size: 24px; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.ov-alert-amount { color: var(--ov-accent, #22d3ee); font-size: 36px; font-weight: 800; font-variant-numeric: tabular-nums; white-space: nowrap; }
@media (prefers-reduced-motion: no-preference) {
  .ov-alert[data-new] { animation: ov-in 0.35s ease-out both; }
}
@keyframes ov-in { from { opacity: 0; transform: translateY(24px); } }

.ov-multi-chat { align-content: end; grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 8px; }
.ov-line { padding: 10px 14px; border-radius: 14px; background: var(--ov-surface, #27272a); font-size: 20px; overflow-wrap: anywhere; }
.ov-line-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; font-size: 16px; }
.ov-line-author { min-inline-size: 0; color: var(--ov-accent, #22d3ee); font-size: 19px; font-weight: 800; overflow-wrap: anywhere; }
.ov-line-body { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4; overflow: hidden; }

.ov-camera-frame { overflow: hidden; }
.ov-frame { position: absolute; inset: 0; border: var(--ov-stroke, 6px) solid var(--ov-primary, #a78bfa); border-radius: var(--ov-radius, 24px); box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.65), inset 0 0 0 2px rgb(255 255 255 / 0.55); }
.ov-corner { position: absolute; inset-block-start: 0; inset-inline-end: 0; inline-size: 18cqmin; block-size: 18cqmin; border: var(--ov-stroke, 6px) solid var(--ov-accent, #22d3ee); border-block-end: 0; border-inline-start: 0; border-start-end-radius: var(--ov-radius, 24px); }
.ov-nameplate { position: absolute; inset-inline-start: calc(var(--ov-stroke, 6px) + 14px); inset-block-end: calc(var(--ov-stroke, 6px) + 14px); max-inline-size: calc(100% - 2 * var(--ov-stroke, 6px) - 28px); padding: 8px 16px; border-radius: 10px; background: var(--ov-surface, #27272a); font-size: 22px; font-weight: 700; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }

@media (forced-colors: active) {
  .ov progress { border: 1px solid CanvasText; }
}
`;

/**
 * Draws one design into `root` and returns the CSS variables that depend on its settings.
 * `settings` is the overlay's settings (or a Studio config), `data` what is happening now.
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
  root.dataset.style = settings.preset || "glass";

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
    root.replaceChildren(
      el("div", "ov-headline", settings.headline || ""),
      el("div", "ov-subtext", settings.subtext || ""),
      el("div", "ov-countdown", clock),
    );
  } else if (kind === "alert-card") {
    const alert = data.alert;
    if (!alert) {
      root.replaceChildren();
    } else {
      const card = el("div", "ov-alert");
      if (alert.fresh) card.dataset.new = "";
      const words = el("div", "ov-alert-words");
      words.append(el("div", "ov-alert-name", alert.name), el("div", "ov-alert-event", alert.event));
      card.append(icon(alert.icon || "bell", 76), words);
      if (alert.amount && settings.showAmount !== false) card.append(el("div", "ov-alert-amount", alert.amount));
      root.replaceChildren(card);
    }
  } else if (kind === "multi-chat") {
    const most = Math.max(2, Math.min(12, number(settings.lines, 6)));
    root.replaceChildren(
      ...(data.lines || []).slice(-most).map((line) => {
        const head = el("div", "ov-line-head");
        if (settings.showPlatform !== false && line.platform) head.append(el("span", "ov-line-platform", line.platform));
        head.append(el("span", "ov-line-author", line.user));
        if (settings.showTime === true && line.time) head.append(el("span", "ov-line-time", line.time));
        const row = el("div", "ov-line");
        row.append(head, el("div", "ov-line-body", line.text));
        return row;
      }),
    );
  } else if (kind === "camera-frame") {
    vars["--ov-stroke"] = number(settings.stroke, 6) + "px";
    vars["--ov-radius"] = number(settings.radius, 24) + "px";
    const nameplate = el("div", "ov-nameplate", settings.label || "");
    nameplate.hidden = !settings.label;
    root.replaceChildren(el("div", "ov-frame"), el("div", "ov-corner"), nameplate);
  }
  return vars;
}

/** The exported page's script: settings and live Streamerz events in, renderOverlay out. */
export function bootOverlay(kind, icons, render) {
  const root = document.getElementById("root");
  const style = document.documentElement.style;
  const data = {};
  let settings = streamerz.settings || {};
  const paint = () => {
    const vars = render(root, kind, settings, data, icons);
    for (const name of Object.keys(vars)) style.setProperty(name, vars[name]);
  };
  let minutes;
  streamerz.onSettings((next) => {
    settings = next;
    for (const role of ["Primary", "Accent", "Background", "Surface", "Text"]) {
      const color = next["palette" + role];
      if (/^#[\da-f]{6}([\da-f]{2})?$/i.test(color)) style.setProperty("--ov-" + role.toLowerCase(), color);
    }
    if (kind === "starting-soon" && minutes !== next.minutes) {
      minutes = next.minutes;
      data.remaining = Math.max(1, Number(minutes) || 5) * 60;
    }
    paint();
  });

  if (kind === "clock") setInterval(paint, 1000);

  if (kind === "starting-soon") {
    const ticking = setInterval(() => {
      data.remaining = Math.max(0, data.remaining - 1);
      paint();
      if (!data.remaining) clearInterval(ticking);
    }, 1000);
  }

  if (kind === "now-playing" && streamerz.song) {
    let song = null;
    const show = () => {
      data.title = song?.title;
      data.artist = song?.artist;
      data.cover = song?.cover;
      data.progress = song?.durationMs ? Math.min(1, streamerz.position(song) / song.durationMs) : 0;
      paint();
    };
    let timer = 0;
    streamerz.song((next) => {
      song = next?.title ? next : null;
      clearInterval(timer);
      if (song?.playing) timer = setInterval(show, 1000);
      show();
    });
  }

  if (kind === "alert-card" && streamerz.alerts) {
    let timer = 0;
    // Only live events: no history, so an old follow never plays again when the source opens.
    streamerz.alerts((line) => {
      const group = {
        follow: "follow",
        sub: "sub",
        resub: "sub",
        giftsub: "sub",
        giftbomb: "sub",
        member: "sub",
        donation: "tip",
        superchat: "tip",
        supersticker: "tip",
        cheer: "tip",
      }[line.kind];
      const wanted = { follow: settings.showFollows, sub: settings.showSubs, tip: settings.showTips };
      if (!group || wanted[group] === false) return;
      let amount = "";
      if (group === "tip") {
        const args = line.args || {};
        const find = (...ends) =>
          args[Object.keys(args).find((key) => ends.some((end) => key.toLowerCase().endsWith(end)))];
        const raw = find("amount");
        const value = Number(raw);
        if (value > 0) {
          try {
            const currency = find("currency", "currencycode");
            amount = new Intl.NumberFormat(undefined, { style: "currency", currency }).format(value);
          } catch {
            amount = String(value);
          }
        } else if (typeof raw === "string" && raw && Number.isNaN(value)) {
          // Already written out, as YouTube sends a Super Chat ("$10.00").
          amount = raw;
        } else if (line.cost) amount = String(line.cost);
      }
      data.alert = {
        name: line.user,
        event: line.event,
        amount,
        icon: { follow: "user-plus", sub: "gift", tip: "hand-coins" }[group],
        fresh: true,
      };
      paint();
      clearTimeout(timer);
      timer = setTimeout(
        () => {
          data.alert = null;
          paint();
        },
        Math.max(2, Math.min(15, Number(settings.duration) || 5)) * 1000,
      );
    });
  }

  if (kind === "multi-chat" && streamerz.chat) {
    data.lines = [];
    const add = (line) => {
      data.lines.push({
        platform: streamerz.platforms?.[line.platform]?.name || line.platform,
        key: line.platform,
        user: line.user,
        userId: line.userId,
        msgId: line.msgId,
        time: line.time,
        text: line.text,
      });
      data.lines.splice(0, data.lines.length - 12);
      paint();
    };
    streamerz.chat(add, {
      history: 12,
      // One message, all of a user's, or with neither the whole chat of that platform.
      removed: (gone) => {
        data.lines = data.lines.filter((line) => {
          if (gone.platform && line.key !== gone.platform) return true;
          if (gone.msgId) return line.msgId !== gone.msgId;
          if (gone.userId) return line.userId !== gone.userId;
          return !gone.platform;
        });
        paint();
      },
    });
  }
}
