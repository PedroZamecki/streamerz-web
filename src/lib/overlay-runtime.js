// How every Studio design is drawn. The Studio preview and the exported browser source use the same
// CSS and the same render function, so what is designed is what OBS shows.
//
// renderOverlay and bootOverlay are copied into the package with Function#toString: each one must be
// self-contained (no imports, nothing from module scope).
import { STYLE_CSS } from "./overlay-styles.js";

export const OVERLAY_CSS = `.ov {
  box-sizing: border-box;
  inline-size: 100%;
  block-size: 100%;
  position: relative;
  overflow: hidden;
  container-type: size;
  display: grid;
  padding: 14px;
  color: var(--ov-text);
  font-family: var(--body), sans-serif;
  line-height: 1.2;
  text-align: start;
  letter-spacing: normal;
}
.ov *, .ov *::before, .ov *::after { box-sizing: border-box; margin: 0; }
.ov [hidden] { display: none; }
.ov svg { fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; flex-shrink: 0; }
.ov-panel { position: relative; isolation: isolate; inline-size: 100%; block-size: 100%; min-inline-size: 0; min-block-size: 0; overflow: hidden; padding: 12px 24px; background: var(--ov-surface); }
.ov-panel::before, .ov-sheet::before { z-index: -1; }
.ov :is(.ov-clock-time, .ov-goal-title, .ov-goal-count, .ov-song-title, .ov-headline, .ov-countdown, .ov-alert-name, .ov-alert-amount, .ov-line-author, .ov-nameplate) { font-family: var(--title), sans-serif; font-weight: 400; }

.ov-clock .ov-panel { display: grid; align-content: center; justify-items: center; gap: 4px; }
.ov-clock-label { max-inline-size: 100%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: var(--ov-accent); font-size: calc(20px * var(--body-size, 1)); }
.ov-clock-time { font-size: min(var(--ov-size, 64px), calc(370px / var(--ov-chars, 3.4) / var(--wide, 1))); line-height: 1; font-variant-numeric: tabular-nums; white-space: nowrap; }

.ov-goal .ov-panel { display: grid; align-content: center; gap: 12px; }
.ov-row { display: flex; justify-content: space-between; align-items: baseline; gap: 14px; }
.ov-goal-title { min-inline-size: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: calc(24px * var(--title-size, 1)); }
.ov-goal-count { white-space: nowrap; font-size: calc(20px * var(--title-size, 1)); font-variant-numeric: tabular-nums; }
.ov progress { appearance: none; inline-size: 100%; block-size: 22px; border: 0; overflow: hidden; background: color-mix(in srgb, var(--ov-text) 18%, var(--ov-surface)); }
.ov progress::-webkit-progress-bar { background: none; }
.ov progress::-webkit-progress-value { background: var(--ov-primary); }
.ov progress::-moz-progress-bar { background: var(--ov-primary); }

.ov-now-playing .ov-panel { display: flex; align-items: center; gap: 16px; padding-block: 8px; }
.ov-art { inline-size: 70px; block-size: 70px; display: grid; place-items: center; overflow: hidden; flex-shrink: 0; background: var(--ov-text); color: var(--ov-surface); }
.ov-art img { inline-size: 100%; block-size: 100%; object-fit: cover; }
.ov-song { flex: 1; min-inline-size: 0; display: grid; gap: 3px; }
.ov-song-title, .ov-song-artist { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.ov-song-title { font-size: calc(23px * var(--title-size, 1)); line-height: 1.15; }
.ov-song-artist { font-size: calc(18px * var(--body-size, 1)); }
.ov.ov-now-playing .ov-song progress { block-size: 8px; margin-block-start: 3px; border-width: 1px; }

.ov-starting-soon { align-content: center; justify-items: center; text-align: center; padding: 8cqmin; }
.ov-sheet { position: relative; isolation: isolate; display: grid; gap: 2.5cqmin; justify-items: inherit; max-inline-size: 100%; }
.ov:is([data-style="comic"], [data-style="scrapbook"], [data-style="deco"]) .ov-sheet { padding: 7cqmin 10cqmin 8cqmin; background: var(--ov-surface); }
.ov-headline { max-inline-size: 100%; font-size: 11cqmin; line-height: 1; overflow-wrap: anywhere; }
.ov-subtext { max-inline-size: 100%; font-size: calc(5cqmin * var(--body-size, 1)); overflow-wrap: anywhere; }
.ov-countdown { font-size: 12cqmin; line-height: 1; font-variant-numeric: tabular-nums; color: var(--ov-accent); }

.ov-alert { display: flex; align-items: center; gap: 22px; }
.ov-alert > svg { color: var(--ov-primary); }
.ov-alert-words { flex: 1; min-inline-size: 0; display: grid; gap: 6px; }
.ov-alert-name { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: calc(40px * var(--title-size, 1)); line-height: 1.12; }
.ov-alert-event { font-size: calc(26px * var(--body-size, 1)); display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.ov-alert-amount { color: var(--ov-accent); font-size: calc(38px * var(--title-size, 1)); font-variant-numeric: tabular-nums; white-space: nowrap; }

.ov-multi-chat { align-content: end; grid-template-columns: minmax(0, 1fr); }
.ov-multi-chat .ov-panel { display: flex; flex-direction: column; justify-content: flex-end; block-size: auto; max-block-size: calc(100cqb - 28px); }
.ov-line { flex: none; padding-block: 9px; font-size: calc(21px * var(--body-size, 1)); overflow-wrap: anywhere; }
.ov-line-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; font-size: 0.8em; }
.ov-line-author { min-inline-size: 0; color: var(--ov-accent); font-size: calc(21px * var(--title-size, 1)); overflow-wrap: anywhere; }
.ov-line-body { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4; overflow: hidden; }

.ov-frame { position: absolute; inset: 14px; border: var(--ov-stroke, 6px) solid var(--ov-primary); border-radius: var(--ov-radius, 0); }
.ov .ov-nameplate { position: absolute; inset-inline-start: 34px; inset-block-end: 4px; inline-size: fit-content; block-size: auto; max-inline-size: calc(100% - 68px); padding: 6px 18px; font-size: calc(24px * var(--title-size, 1)); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.ov[data-style="scrapbook"] .ov-nameplate { overflow: visible; }

@media (forced-colors: active) {
  .ov progress { border: 1px solid CanvasText; }
}
${STYLE_CSS}`;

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
  } else if (kind === "alert-card") {
    const alert = data.alert;
    if (!alert) {
      root.replaceChildren();
    } else {
      const card = el("div", "ov-panel ov-alert");
      if (alert.fresh) card.dataset.new = "";
      const words = el("div", "ov-alert-words");
      words.append(el("div", "ov-alert-name", alert.name), el("div", "ov-alert-event", alert.event));
      card.append(icon(alert.icon || "bell", 76), words);
      if (alert.amount && settings.showAmount !== false) card.append(el("div", "ov-alert-amount", alert.amount));
      root.replaceChildren(card);
    }
  } else if (kind === "multi-chat") {
    const most = Math.max(2, Math.min(12, number(settings.lines, 6)));
    const lines = (data.lines || []).slice(-most).map((line) => {
      const head = el("div", "ov-line-head");
      if (settings.showPlatform !== false && line.platform) head.append(el("span", "ov-line-platform", line.platform));
      head.append(el("span", "ov-line-author", line.user));
      if (settings.showTime === true && line.time) head.append(el("span", "ov-line-time", line.time));
      const row = el("div", "ov-line");
      row.append(head, el("div", "ov-line-body", line.text));
      return row;
    });
    if (lines.length) root.replaceChildren(panel(...lines));
    else root.replaceChildren();
  } else if (kind === "camera-frame") {
    vars["--ov-stroke"] = number(settings.stroke, 6) + "px";
    vars["--ov-radius"] = number(settings.radius, 0) + "px";
    const nameplate = el("div", "ov-panel ov-nameplate", settings.label || "");
    nameplate.hidden = !settings.label;
    root.replaceChildren(el("div", "ov-frame"), nameplate);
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
