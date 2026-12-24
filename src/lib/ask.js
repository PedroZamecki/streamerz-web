// "Just ask.": a request in plain words, and what it asked for turns up on a stream that starts with nothing on it.
// Every request adds to what is already there, as it does in the app. Left alone, it goes through them by itself.
import { iconEl } from "./icons.js";
import { stream } from "./stage.js";

const section = document.getElementById("ask");
const room = section?.querySelector(".room");
const box = section?.querySelector(".ask-box");
const asks = section ? JSON.parse(section.dataset.asks) : [];
const still = matchMedia("(prefers-reduced-motion: reduce)");
let live, person, props, run = 0, at = -1, touched = false, timer = 0, near = false;

const el = (name, text = "", tag = "div") => Object.assign(document.createElement(tag), { className: name, textContent: text });
const picture = (src, name = "") => Object.assign(new Image(), { src, className: name, alt: "" });
const pause = (ms) => new Promise((done) => { setTimeout(done, still.matches ? 0 : ms); });

function light(...colors) {
  room.style.setProperty("--one", colors[0] ?? "transparent");
  room.style.setProperty("--two", colors[1] ?? colors[0] ?? "transparent");
  room.toggleAttribute("data-lit", colors.length > 0);
  dispatchEvent(new CustomEvent("lights", { detail: colors[0] || "#ffffff" }));
}

// Two wings beat, and the way across the room is a curve of its own for each one.
function butterfly(i) {
  const one = el("butterfly");
  one.append(picture(`/sets/naturalist/${i % 2 ? "teal" : "blue"}.webp`));
  const size = 5 + (i * 5) % 6, low = 25 + (i * 29) % 50, side = i % 3 ? 1 : -1;
  one.style.cssText = `inline-size:${size}cqw;left:50cqw;top:0`;
  one.firstChild.style.animationDelay = `${-i * 90}ms`;
  props.append(one);
  if (still.matches) {
    one.style.cssText += `;left:${8 + i * 9}cqw;top:${low}cqh`;
    return;
  }
  const point = (x, y, turn) => ({ transform: `translate(${x * side}cqw, ${y}cqh) rotate(${turn * side}deg)` });
  one.animate([point(-62, low + 20, 40), point(-30, low - 22, 15), point(0, i % 3 ? 74 : 2, 50), point(28, low - 16, 10), point(64, low - 40, 35)],
    { duration: 4200 + (i * 517) % 1700, delay: i * 170, easing: "linear", fill: "both" }).finished.then(() => one.remove(), () => {});
}

const CROWN = ["poppy", "daisy", "rose", "blue", "daisy", "poppy", "blue", "rose", "daisy", "blue", "poppy"];
const DO = {
  async chat(words) {
    room.dataset.chat = "";
    for (const [user, text] of words.lines) { await pause(330); live.say(user, text); }
  },
  async crown() {
    live.alert({ kind: "sub", user: "tofu_wizard" });
    await pause(500);
    const crown = el("crown");
    person.append(crown);
    for (const [i, name] of CROWN.entries()) {
      const angle = (197 + i * 14.6) * Math.PI / 180, bloom = picture(`/images/flowers/${name}.webp`);
      bloom.style.cssText = `left:${50.6 + Math.cos(angle) * 9.9}%;top:${25.5 + Math.sin(angle) * 19.5}%;inline-size:${name === "blue" || name === "daisy" ? 4.6 : 6}%;--turn:${i * 47}deg`;
      crown.append(bloom);
      await pause(75);
    }
  },
  async butterflies(words) {
    live.say("mossy_toad", words.kind);
    await pause(550);
    for (let i = 0; i < 11; i += 1) butterfly(i);
  },
  async lights() {
    live.say("kiwi.exe", "!light pink");
    await pause(500);
    light("#ff2d92", "#ff7a3d");
    await pause(950);
    live.say("beetlejam", "!light blue");
    await pause(500);
    light("#2f6bff", "#b02dff");
  },
  async raven(words) {
    props.append(picture("/sets/arcana/raven.webp", "raven"));
    await pause(850);
    const said = el("caw", words.raven);
    props.append(said);
    await pause(900);
    live.say("soupdragon", words.answer);
  },
};

/** Back to a bare stream, or to what the earlier requests left on it. */
function clear(all) {
  props.replaceChildren();
  light();
  if (!all) return;
  delete room.dataset.chat;
  person.replaceChildren();
}

async function play(index) {
  const mine = ++run, alive = () => mine === run, { id, text, made, words = {} } = asks[index];
  at = index;
  for (const button of section.querySelectorAll("[data-ask]")) button.setAttribute("aria-pressed", String(button.dataset.ask === id));
  clear(index === 0);
  if (id === "crown") person.replaceChildren();
  // Later requests talk in the chat that the first one made.
  if (index > 0) room.dataset.chat = "";
  const typed = el("typed", "", "span"), built = el("built");
  box.replaceChildren(iconEl("sparkles", 22), typed, built);
  delete box.dataset.sent;
  const start = performance.now(), length = still.matches ? 0 : text.length * 26;
  for (let part = 0; alive() && part < 1;) {
    part = length ? Math.min(1, (performance.now() - start) / length) : 1;
    typed.textContent = text.slice(0, Math.round(text.length * part));
    if (part < 1) await new Promise(requestAnimationFrame);
  }
  await pause(260);
  if (!alive()) return;
  box.dataset.sent = "";
  for (const [icon, label] of made) {
    await pause(330);
    if (!alive()) return;
    const step = el("step");
    step.append(iconEl(icon, 16), el("", label, "span"));
    built.append(step);
  }
  await pause(300);
  if (!alive()) return;
  await DO[id](words);
  if (!alive()) return;
  box.dataset.done = id;
  if (!touched) later(3600);
}

function later(ms) {
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (touched || still.matches) return;
    if (!near || document.hidden) return later(1500);
    play((at + 1) % asks.length);
  }, ms);
}

if (section) {
  new IntersectionObserver((entries) => {
    near = entries.at(-1).isIntersecting;
    section.toggleAttribute("data-near", near);
    if (!near || live) return;
    live = stream("desk", "wide", []);
    person = live.root.querySelector(".person");
    props = el("props");
    live.root.querySelector(".cam").append(el("wash"));
    live.root.append(props);
    room.replaceChildren(live.root);
    play(0);
  }, { rootMargin: "160px" }).observe(section);
  for (const button of section.querySelectorAll("[data-ask]")) {
    button.addEventListener("click", () => {
      touched = true;
      if (live) play(asks.findIndex(({ id }) => id === button.dataset.ask));
    });
  }
}

// Blocks that keep joining into something new: a trigger, and two things to do about it.
const mix = document.getElementById("mix");
if (mix) {
  const names = [...document.querySelectorAll(".wall-row > div > a:nth-child(-n + 26)")];
  const starts = names.filter(({ pathname }) => pathname.includes("/triggers/")), acts = names.filter(({ pathname }) => pathname.includes("/subactions/"));
  let turn = 0, seen = false;
  const swap = () => {
    const place = [0, 1, 2][turn % 3], from = place ? acts : starts;
    const next = from[(turn * 7 + place * 3) % from.length].cloneNode(true);
    turn += 1;
    mix.querySelectorAll("a")[place].replaceWith(next);
  };
  new IntersectionObserver((entries) => { seen = entries.at(-1).isIntersecting; }).observe(mix);
  if (!still.matches) setInterval(() => { if (seen && !document.hidden && !mix.matches(":hover, :focus-within")) swap(); }, 700);
}
