// "When this, do that.": pick something that happens on a stream and its steps run, one after the other, on a live one.
// Left alone, it goes through them by itself while it is on the screen.
import { iconEl } from "./icons.js";
import { stream } from "./stage.js";

const section = document.getElementById("machine");
const stage = section?.querySelector(".machine-stage");
const chain = section?.querySelector(".chain");
const moments = section ? JSON.parse(section.dataset.moments) : [];
const still = matchMedia("(prefers-reduced-motion: reduce)");
const PLATFORM = { twitch: "#a970ff", kick: "#53fc18", youtube: "#ff0033", tiktok: "#fe2c55" };
const HOST = "nyxhollow";
let live, props, run = 0, at = -1, touched = false, timer = 0, near = false;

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
  dispatchEvent(new CustomEvent("lights", { detail: color || "#ffffff" }));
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
    () => live.alert({ kind: "raid", user: "GrumpyWaffle", args: { viewers: 250 } }),
    (words) => live.say(HOST, words.answer),
    (words) => {
      put("flash");
      put("clip", el("shot"), iconEl("video", 18), el("", words.clip, "span"));
    },
  ],
  gift: [
    (words, alive) => {
      const number = el("number", "x1", "b");
      const who = el("who");
      who.append(el("", "lampgoblin", "strong"), el("", words.gift, "span"));
      put("combo gilded", picture("/sets/naturalist/roses.webp"), who, number);
      return count(1, 50, 1100, (value) => { number.textContent = `x${value}`; }, alive);
    },
    () => { light("#ff4d6d"); rain(["/sets/naturalist/roses.webp", "/sets/naturalist/poppy.webp"]); },
    (words) => { put("voice", iconEl("volume-2", 22), bars(16), el("", words.voice, "span")); },
    (words, alive) => {
      const fill = el("fill"), number = el("", "412", "b"), track = el("track");
      track.append(fill);
      put("goal gilded", el("", words.goal, "span"), number, track);
      return count(412, 462, 900, (value) => { number.textContent = `${value} / 500`; fill.style.inlineSize = `${value / 5}%`; }, alive);
    },
  ],
  song: [
    () => live.say("kiwi.exe", "!song midnight toast"),
    () => {
      const words = el("who"), line = el("track");
      line.append(el("fill"));
      words.append(el("", "Midnight Toast", "strong"), el("", "The Left Shoes", "span"), line);
      put("song gilded", picture("/sets/arcana/moon.webp"), words, bars(9));
    },
    (words) => live.say(HOST, words.answer),
  ],
  spam: [
    () => live.say("fr33_v1ews", "CHEAP VIEWERS >>> best-v1ews .example", "spam"),
    () => { put("caught", iconEl("shield-check", 26)); },
    () => live.remove("spam"),
    (words) => { put("note gilded", iconEl("clock", 22), el("", "fr33_v1ews", "strong"), el("", words.out, "span")); },
  ],
  poll: [
    (words) => {
      const board = put("poll gilded", el("", words.ask, "strong"));
      words.options.forEach((option, i) => {
        const row = el("option"), track = el("track");
        track.append(...Object.values(PLATFORM).map((color) => Object.assign(el("vote"), { style: `background:${color}` })));
        row.append(el("", String(i + 1), "b"), el("", option, "span"), track, el("share", "0%", "em"));
        board.append(row);
      });
    },
    (words, alive) => {
      const votes = [[9, 3, 6, 4], [16, 12, 9, 14], [7, 6, 5, 9]];
      const rows = [...props.querySelectorAll(".option")];
      ["mossy_toad", "soupdragon", "ohnoezra"].forEach((user, i) => setTimeout(() => alive() && live.say(user, ["2", "2 2 2", "3"][i]), i * 420));
      return count(0, 100, 1700, (value) => rows.forEach((row, i) => {
        [...row.querySelectorAll(".vote")].forEach((vote, k) => { vote.style.inlineSize = `${votes[i][k] * value / 60}%`; });
        row.querySelector(".share").textContent = `${Math.round(votes[i].reduce((a, b) => a + b) * value / 100)}%`;
      }), alive);
    },
    () => { props.querySelectorAll(".option")[1].classList.add("won"); light("#ffd978"); },
  ],
  ai: [
    async (words, alive) => {
      const text = el("", "", "span");
      put("ask", iconEl("sparkles", 20), text);
      await count(0, words.ask.length, 1300, (value) => { text.textContent = words.ask.slice(0, value); }, alive);
    },
    (words) => { props.querySelector(".ask").append(el("made", "!died", "code")); void words; },
    (words) => { put("deaths gilded", el("", words.deaths, "span"), el("number", "0", "b")); },
    async (words, alive) => {
      const number = props.querySelector(".deaths b");
      for (let i = 1; i <= 3 && alive(); i += 1) {
        live.say(["mossy_toad", "beetlejam", "kiwi.exe"][i - 1], "!died");
        number.textContent = String(i);
        number.classList.remove("hit");
        void number.offsetWidth;
        number.classList.add("hit");
        await pause(520);
      }
    },
  ],
  heart: [
    (words, alive) => {
      const number = el("number", "88", "b");
      put("heart gilded", iconEl("heart", 34), number, el("", "bpm", "span"));
      return count(88, 141, 1500, (value) => { number.textContent = String(value); props.querySelector(".heart").style.setProperty("--beat", `${60 / value}s`); }, alive);
    },
    () => { light("#ff2d2d"); stage.dataset.close = ""; },
    (words) => live.say(HOST, words.answer),
  ],
  brb: [
    () => { put("muted", iconEl("mic-off", 26)); },
    () => {
      const frame = el("scene", "", "iframe");
      const settings = { channel: HOST, minutes: 5, socials: [{ platform: "Twitch", handle: "@" + HOST }], main: "#17302a", second: "#d2a64c", display: "Cinzel Decorative", hand: "Grenze Gotisch", text: "IM Fell English" };
      frame.src = "/sets/arcana/background#" + encodeURIComponent(JSON.stringify({ settings }));
      const card = el("scene", "", "iframe");
      card.src = "/sets/arcana/brb#" + encodeURIComponent(JSON.stringify({ lang: document.documentElement.lang, settings }));
      for (const page of [frame, card]) { page.tabIndex = -1; page.setAttribute("aria-hidden", "true"); }
      props.prepend(frame, card);
    },
    () => { light("#d2a64c"); put("voice music", iconEl("music", 22), bars(16), el("", "Midnight Toast", "span")); },
  ],
};

const pause = (ms) => new Promise((done) => { setTimeout(done, ms); });

function reset() {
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

async function play(index) {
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
  await pause(still.matches ? 0 : 650);
  for (const [i, step] of steps.entries()) {
    if (!alive()) return;
    step.classList.add("on");
    await Promise.all([DO[moment.id][i](moment.words ?? {}, alive), pause(still.matches ? 0 : 1050)]);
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

if (section) {
  new IntersectionObserver((entries) => {
    near = entries.at(-1).isIntersecting;
    section.toggleAttribute("data-near", near);
    if (!near || live) return;
    live = stream("rift");
    props = el("props");
    live.root.append(props);
    stage.replaceChildren(live.root);
    play(0);
  }, { rootMargin: "160px" }).observe(section);
  for (const button of section.querySelectorAll("[data-moment]")) {
    button.addEventListener("click", () => {
      touched = true;
      if (live) play(moments.findIndex(({ id }) => id === button.dataset.moment));
    });
  }
}
