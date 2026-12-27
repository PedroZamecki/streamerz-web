// "When this, do that.": pick something that happens on a stream and its steps run, one after the other, on a live one.
// Left alone, it goes through them by itself while it is on the screen.
import { iconEl } from "./icons.js";
import { isPhoneViewport, whenScrollSettles } from "./idle-mount.js";
import { isMusicPlaying, musicElapsed, onMusicChange, readSpectrum, startMusic, stopMusic } from "./music.js";
import { waitAllReady, waitFrame } from "./preload.js";
import { revealStream, stream } from "./stage.js";

const section = document.getElementById("machine");
const stage = section?.querySelector(".machine-stage");
const chain = section?.querySelector(".chain");
const moments = section ? JSON.parse(section.dataset.moments) : [];
const still = matchMedia("(prefers-reduced-motion: reduce)");
const PLATFORM = { twitch: "#a970ff", kick: "#53fc18", youtube: "#ff0033", tiktok: "#fe2c55" };
const HOST = "nyxhollow";
let live, props, run = 0, at = -1, touched = false, timer = 0, near = false, cleanup = [];
let giftCombo = 0, roseGoal = 412;

const clean = () => {
  for (const fn of cleanup) fn();
  cleanup = [];
};
const formatClock = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec) % 60).padStart(2, "0")}`;

function musicControl(words, barWrap, progressFill, timeLabel, autoStart) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "music-ctl";
  const paintBtn = () => {
    const on = isMusicPlaying("machine");
    btn.setAttribute("aria-pressed", String(on));
    btn.setAttribute("aria-label", on ? words.stop : words.play);
    btn.title = on ? words.stop : words.play;
    btn.replaceChildren(iconEl(on ? "square" : "play", 14));
    barWrap.classList.toggle("paused", !on);
  };
  btn.addEventListener("click", () => {
    if (isMusicPlaying("machine")) stopMusic("machine");
    else startMusic("machine");
  });
  if (autoStart) startMusic("machine");
  paintBtn();
  const off = onMusicChange(paintBtn);
  const spectrum = new Uint8Array(128);
  const items = [...barWrap.children];
  let raf = 0;
  let elapsed = 0;
  let lastTick = performance.now();
  const loop = (now) => {
    raf = 0;
    if (!barWrap.isConnected) return;
    const on = isMusicPlaying("machine");
    const dt = Math.min(0.2, (now - lastTick) / 1000);
    lastTick = now;
    if (on) {
      elapsed = musicElapsed();
      if (readSpectrum(spectrum)) {
        for (let i = 0; i < items.length; i += 1) {
          const val = spectrum[Math.floor(3 + (i / items.length) * 42)] / 255;
          items[i].style.transform = `scaleY(${(0.18 + Math.min(1, val * 1.15) * 0.82).toFixed(2)})`;
        }
      }
      if (progressFill) progressFill.style.transform = `scaleX(${((elapsed % 168) / 168).toFixed(4)})`;
      if (timeLabel) timeLabel.textContent = `${formatClock(elapsed % 168)} / 2:48`;
    } else if (dt > 0) {
      for (const bar of items) bar.style.transform = "scaleY(0.2)";
    }
    if (!document.hidden && near) raf = requestAnimationFrame(loop);
  };
  const kick = () => { if (!raf && !document.hidden && near) { lastTick = performance.now(); raf = requestAnimationFrame(loop); } };
  kick();
  const offKick = onMusicChange(kick);
  cleanup.push(() => {
    off();
    offKick();
    cancelAnimationFrame(raf);
    stopMusic("machine");
  });
  return btn;
}

const el = (name, text = "", tag = "div") => Object.assign(document.createElement(tag), { className: name, textContent: text });
const picture = (src, name = "") => Object.assign(new Image(), { src, className: name, alt: "" });
const logo = (platform) => picture(`/images/platforms/${platform}.svg`, "logo");

/** Puts something on the stream; it leaves when the next moment starts. */
function put(name, ...parts) {
  const prop = el(`prop ${name}`);
  prop.append(...parts);
  props.append(prop);
  return prop;
}

function light(color) {
  stage.style.setProperty("--glow", color);
  stage.toggleAttribute("data-lit", Boolean(color));
}

/** Calls `tell` with a number on its way from one to another. */
async function count(from, to, ms, tell, alive) {
  const start = performance.now();
  for (let part = still.matches ? 1 : 0; alive(); part = Math.min(1, (performance.now() - start) / ms)) {
    tell(Math.round(from + (to - from) * (1 - (1 - part) ** 3)));
    if (part === 1) return;
    await new Promise(requestAnimationFrame);
  }
}

function rain(sources, amount = 26) {
  if (still.matches) return;
  for (let i = 0; i < amount; i += 1) {
    const one = picture(sources[i % sources.length], "falling");
    const size = 5 + (i * 7) % 6;
    one.style.cssText = `inline-size:${size}cqw;left:${(i * 37) % 100}%`;
    props.append(one);
    one.animate([{ transform: `translateY(-30cqh) rotate(${i * 40}deg)` }, { transform: `translateY(130cqh) rotate(${i * 40 + 200}deg)` }],
      { duration: 2600 + (i * 331) % 1500, delay: i * 70, easing: "cubic-bezier(.3,0,.8,.8)", fill: "both" }).finished.then(() => one.remove(), () => {});
  }
}

function bars(amount) {
  const wave = el("bars");
  for (let i = 0; i < amount; i += 1) {
    const bar = el("");
    bar.style.animationDelay = `${-((i * 173) % 900)}ms`;
    wave.append(bar);
  }
  return wave;
}

// What each step really does. `words` are the texts of that moment, already in the visitor's language.
const DO = {
  raid: [
    () => light("#a970ff"),
    () => live.alert({ kind: "raid", user: "GrumpyWaffle", args: { viewers: 214 } }),
    (words) => live.say(HOST, words.answer),
    (words) => {
      put("flash");
      put("clip", el("shot"), iconEl("video", 18), el("", words.clip, "span"));
    },
  ],
  gift: [
    (words, alive) => {
      const startCombo = giftCombo;
      giftCombo = startCombo + 50;
      const number = el("number", `x${Math.max(1, startCombo)}`, "b");
      const who = el("who");
      who.append(el("", "lampgoblin", "strong"), el("", words.gift, "span"));
      put("combo gilded", picture("/sets/naturalist/roses.webp"), who, number);
      return count(Math.max(1, startCombo), giftCombo, 1000, (value) => { number.textContent = `x${value}`; }, alive);
    },
    () => { light("#ff4d6d"); rain(["/sets/naturalist/roses.webp", "/sets/naturalist/poppy.webp"]); },
    (words) => { put("voice", iconEl("volume-2", 22), bars(16), el("", words.voice, "span")); },
    (words, alive) => {
      const from = roseGoal >= 500 ? 412 : roseGoal;
      const to = Math.min(500, from + 50);
      roseGoal = to;
      const fill = el("fill"), number = el("", `${from} / 500`, "b"), track = el("track");
      track.append(fill);
      put("goal gilded", el("", words.goal, "span"), number, track);
      return count(from, to, 900, (value) => { number.textContent = `${value} / 500`; fill.style.inlineSize = `${value / 5}%`; }, alive);
    },
  ],
  song: [
    () => live.say("kiwi.exe", "!song midnight toast"),
    (words, alive, fromUser) => {
      const info = el("who"), line = el("track"), fill = el("fill live-fill"), time = el("song-time", "0:00 / 2:48", "span");
      line.append(fill);
      const meta = el("song-meta");
      meta.append(el("", "The Left Shoes", "span"), time);
      info.append(el("", "Midnight Toast", "strong"), meta, line);
      const wave = bars(7);
      wave.classList.add("live-bars");
      const btn = musicControl(words, wave, fill, time, fromUser);
      put("song gilded", picture("/sets/arcana/moon.webp"), info, wave, btn);
    },
    (words) => live.say(HOST, words.answer),
  ],
  spam: [
    () => live.say("fr33_v1ews", "CHEAP VIEWERS >>> best-v1ews .example", "spam"),
    () => { put("caught", iconEl("shield-check", 26)); },
    () => live.remove("spam"),
    (words) => {
      let remaining = 600;
      const clock = el("timeout-clock", formatClock(remaining), "span");
      put("note gilded", iconEl("clock", 22), el("", "fr33_v1ews", "strong"), el("", words.out, "span"), clock);
      const tick = setInterval(() => {
        if (!clock.isConnected || !near || document.hidden) return;
        remaining = Math.max(0, remaining - 1);
        clock.textContent = formatClock(remaining);
      }, 1000);
      cleanup.push(() => clearInterval(tick));
    },
  ],
  poll: [
    (words) => {
      const board = put("poll gilded", el("", words.ask, "strong"));
      const counts = [[9, 3, 6, 4], [16, 12, 9, 14], [7, 6, 5, 9]];
      board._counts = counts.map((row) => [...row]);
      const render = (scale = 1, pickWinner = false) => {
        const totals = board._counts.map((r) => r.reduce((a, b) => a + b, 0));
        const grand = totals.reduce((a, b) => a + b, 0) || 1;
        const max = Math.max(...totals);
        const rows = [...board.querySelectorAll(".option")];
        rows.forEach((row, i) => {
          [...row.querySelectorAll(".vote")].forEach((vote, k) => {
            vote.style.inlineSize = `${(board._counts[i][k] / grand) * 100 * scale}%`;
          });
          row.querySelector(".share").textContent = `${Math.round((totals[i] / grand) * 100 * scale)}%`;
          if (pickWinner) row.classList.toggle("won", totals[i] === max);
        });
      };
      board._render = render;
      words.options.forEach((option, i) => {
        const row = el("option", "", "button"), track = el("track");
        row.type = "button";
        row.title = words.hint || option;
        track.append(...Object.values(PLATFORM).map((color) => Object.assign(el("vote"), { style: `background:${color}` })));
        row.append(el("", String(i + 1), "b"), el("", option, "span"), track, el("share", "0%", "em"));
        row.addEventListener("click", () => {
          board._counts[i][0] += 6;
          render(1, true);
          live.say("you", String(i + 1));
        });
        board.append(row);
      });
    },
    (words, alive) => {
      const board = props.querySelector(".poll");
      ["mossy_toad", "soupdragon", "ohnoezra"].forEach((user, i) => setTimeout(() => alive() && live.say(user, ["2", "2 2 2", "3"][i]), i * 420));
      return count(0, 100, 1400, (value) => board?._render(value / 100, false), alive);
    },
    () => {
      const board = props.querySelector(".poll");
      board?._render(1, true);
      light("#ffd978");
    },
  ],
  heart: [
    (words, alive) => {
      const number = el("number", "88", "b");
      const badge = put("heart gilded", iconEl("heart", 34), number, el("", "bpm", "span"));
      return count(88, 141, 1300, (value) => { number.textContent = String(value); badge.style.setProperty("--beat", `${60 / value}s`); }, alive).then(() => {
        if (!alive() || still.matches) return;
        const deltas = [2, -1, 3, -2, 1, -3, 0];
        let step = 0;
        const pulse = setInterval(() => {
          if (!badge.isConnected || !near || document.hidden) return;
          const bpm = 141 + deltas[step % deltas.length];
          step += 1;
          number.textContent = String(bpm);
          badge.style.setProperty("--beat", `${60 / bpm}s`);
        }, 1800);
        cleanup.push(() => clearInterval(pulse));
      });
    },
    () => { light("#ff2d2d"); stage.dataset.close = ""; },
    (words) => live.say(HOST, words.answer),
  ],
  brb: [
    () => { put("muted", iconEl("mic-off", 26)); },
    async (words, alive) => {
      const wrap = el("brb-stage staging");
      const frame = el("scene", "", "iframe");
      const settings = { channel: HOST, minutes: 5, socials: [{ platform: "Twitch", handle: "@" + HOST }], main: "#17302a", second: "#d2a64c", display: "Cinzel Decorative", hand: "Grenze Gotisch", text: "IM Fell English" };
      frame.src = "/sets/arcana/background#" + encodeURIComponent(JSON.stringify({ settings }));
      const card = el("scene", "", "iframe");
      card.src = "/sets/arcana/brb#" + encodeURIComponent(JSON.stringify({ lang: document.documentElement.lang, settings }));
      for (const page of [frame, card]) { page.tabIndex = -1; page.setAttribute("aria-hidden", "true"); }
      wrap.append(frame, card);
      props.prepend(wrap);
      await waitAllReady([waitFrame(frame, 3500), waitFrame(card, 3500)], 3500);
      if (alive() && wrap.isConnected) wrap.classList.remove("staging");
      else wrap.remove();
    },
    (words, alive, fromUser) => {
      light("#d2a64c");
      const wave = bars(12);
      wave.classList.add("live-bars");
      const btn = musicControl(words, wave, null, null, fromUser);
      put("voice music", iconEl("music", 22), wave, el("", "Midnight Toast", "span"), btn);
    },
  ],
};

const pause = (ms) => new Promise((done) => { setTimeout(done, ms); });

function reset() {
  clean();
  props.replaceChildren();
  delete stage.dataset.close;
  light("");
}

function node(icon, label) {
  const item = document.createElement("li");
  const tile = el("tile");
  tile.append(iconEl(icon, 20));
  item.append(tile, el("", label, "span"));
  return item;
}

async function play(index, fromUser = false) {
  const mine = ++run, alive = () => mine === run, moment = moments[index];
  at = index;
  for (const button of section.querySelectorAll("[data-moment]")) button.setAttribute("aria-pressed", String(button.dataset.moment === moment.id));
  reset();
  const when = document.createElement("li");
  when.className = "when on";
  const tile = el("tile");
  tile.append(moment.platform ? logo(moment.platform) : iconEl(moment.icon, 20));
  const said = el("said");
  said.append(el("", moment.who, "strong"), el("", moment.text, "span"));
  when.append(tile, said);
  const steps = moment.steps.map(([icon, label]) => node(icon, label));
  chain.replaceChildren(when, ...steps);
  await pause(still.matches ? 0 : fromUser ? 220 : 650);
  for (const [i, step] of steps.entries()) {
    if (!alive()) return;
    step.classList.add("on");
    await Promise.all([DO[moment.id][i](moment.words ?? {}, alive, fromUser), pause(still.matches ? 0 : fromUser ? 680 : 1050)]);
    if (alive()) step.classList.add("done");
  }
  if (alive() && !touched) later(3200);
}

// The next one comes by itself only while somebody can see it and hasn't pressed anything.
function later(ms) {
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (touched || still.matches) return;
    if (!near || document.hidden) return later(1500);
    play((at + 1) % moments.length);
  }, ms);
}

function ensureLive() {
  if (live) return;
  live = stream("rift");
  props = el("props");
  live.root.append(props);
  revealStream(stage, live);
}

if (section) {
  let cancelMount = () => {};
  const phone = isPhoneViewport();
  new IntersectionObserver((entries) => {
    near = entries.at(-1).isIntersecting;
    section.toggleAttribute("data-near", near);
    live?.setVisible(near && !document.hidden);
    cancelMount();
    if (!near) { stopMusic("machine"); return; }
    if (live) return;
    cancelMount = whenScrollSettles(() => {
      if (!near || live || document.hidden) return;
      ensureLive();
      play(0, false);
    }, 240, phone);
  }, phone ? { threshold: 0.15 } : { rootMargin: "160px" }).observe(section);
  addEventListener("visibilitychange", () => live?.setVisible(near && !document.hidden));
  for (const button of section.querySelectorAll("[data-moment]")) {
    button.addEventListener("click", () => {
      touched = true;
      cancelMount();
      ensureLive();
      play(moments.findIndex(({ id }) => id === button.dataset.moment), true);
    });
  }
}
