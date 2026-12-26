// The home page's own chat box. What you type happens in the particles behind the page: a raid comes in from the
// side, a song moves the bars, a wheel spins. Left alone, it plays one by itself now and then.
import { startField } from "./field.js";
import { closeCamera, openCamera } from "./camera.js";
import { STREAMS, stream } from "./stage.js";
import "./feed.js";

// Building the particles takes a moment. The page's own words are on screen first.
await new Promise((painted) => { requestAnimationFrame(() => setTimeout(painted)); });

const canvas = document.getElementById("field");
const field = canvas && startField(canvas);
const form = document.getElementById("prompt");
const input = form?.querySelector("input");
const words = { ...form?.dataset };
const COLORS = ["#9146ff", "#53fc18", "#ff0033", "#25f4ee"];
let turn = 0;
let touched = false;
let typing = 0;
let back = 0;
let looking = false;

// A short loop made on the spot; nothing to download. The bars follow what is really playing.
let audio, ear;
function song(seconds) {
  audio ??= new AudioContext();
  audio.resume();
  ear ??= new AnalyserNode(audio, { fftSize: 256, smoothingTimeConstant: 0.72 });
  const out = new GainNode(audio, { gain: 0.16 });
  out.connect(ear).connect(audio.destination);
  const beat = 60 / 118, start = audio.currentTime + 0.05;
  const play = (type, from, to, at, length, level) => {
    const voice = new OscillatorNode(audio, { type, frequency: from });
    const gain = new GainNode(audio, { gain: 0 });
    voice.frequency.exponentialRampToValueAtTime(to, at + length);
    gain.gain.setValueAtTime(level, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    voice.connect(gain).connect(out);
    voice.start(at);
    voice.stop(at + length);
  };
  const chords = [[220, 261.6, 329.6], [174.6, 220, 261.6], [261.6, 329.6, 392], [196, 246.9, 293.7]];
  for (let i = 0; i * beat < seconds; i += 1) {
    const at = start + i * beat, chord = chords[Math.floor(i / 4) % 4];
    play("sine", 150, 42, at, 0.28, 1.6);
    for (let k = 0; k < 4; k += 1) play("sawtooth", chord[k % 3] * (k === 3 ? 4 : 2), chord[k % 3] * (k === 3 ? 4 : 2) + 0.1, at + k * beat / 4, 0.16, 0.24);
    play("square", chord[0] / 2, chord[0] / 2 + 0.1, at + beat / 2, 0.22, 0.4);
    play("triangle", 7200, 5200, at + beat / 2, 0.05, 0.5);
  }
  out.gain.setValueAtTime(0.16, start + seconds - 0.4);
  out.gain.linearRampToValueAtTime(0, start + seconds);
}

const heard = new Uint8Array(128);
function follow(bars) {
  if (ear && audio.state === "running") {
    ear.getByteFrequencyData(heard);
    for (let i = 0; i < bars.length; i += 1) {
      const loud = heard[Math.floor(2 + (i / bars.length) ** 1.35 * 78)] / 255 * (0.8 + i / bars.length * 0.7);
      bars[i] += (0.03 + Math.min(1, loud) ** 1.5 * 0.95 - bars[i]) * 0.45;
    }
    return;
  }
  const now = performance.now() / 1000;
  for (let i = 0; i < bars.length; i += 1) {
    const beat = Math.exp(-((now * 1.97) % 1) * 3);
    const tall = 0.12 + 0.5 * Math.abs(Math.sin(i * 1.7 + now * 2.1) * Math.cos(i * 0.43 - now * 1.3)) + 0.4 * beat * Math.exp(-i / 9);
    bars[i] += (tall - bars[i]) * 0.3;
  }
}

function later(ms) {
  clearTimeout(back);
  back = setTimeout(() => { field.listen(null); field.hold(null); }, ms);
}

function wave(force = 1) {
  const box = field.shape?.getBoundingClientRect();
  if (box) field.shock(box.left + box.width / 2, box.top + box.height / 2, force);
}

const COMMANDS = {
  async raid() {
    field.color("#9146ff");
    await field.hold({ words: `${words.raid} 250`, color: "#a970ff" });
    for (const part of [0.35, 0.3, 0.25, 0.2]) { field.rush(part, 1); await field.wait(170); }
    wave(1);
    later(4600);
  },
  async song(sound) {
    field.color("#1ed760");
    if (sound) song(7.5);
    field.listen(follow);
    await field.hold({ kind: "bars" });
    later(7600);
  },
  async clip() {
    field.color("#ffffff");
    wave(-1.6);
    await field.wait(420);
    await field.hold({ words: words.clip });
    wave(1.4);
    later(3400);
  },
  async spin() {
    field.color("#ffffff");
    await field.hold({ kind: "wheel" });
    await field.wait(700);
    field.spin(4 + Math.random(), 4.2);
    await field.wait(4400);
    if (!field.still) wave(1.2);
    await field.hold({ words: words.spin });
    later(3200);
  },
};

COMMANDS.cam = async (asked) => {
  if (!asked) return undefined;
  if (looking) return closeCamera();
  try {
    field.look(await openCamera());
    looking = true;
    field.color("#ffffff");
    await field.hold({ kind: "camera" });
    return wave(1);
  } catch {
    return wave(-1);
  }
};
addEventListener("camera:closed", () => {
  if (!looking) return;
  looking = false;
  field.look(null);
  field.hold(null);
});

function say(text, sound) {
  const command = /^!?(raid|song|clip|spin|cam)\b/i.exec(text)?.[1].toLowerCase();
  clearTimeout(back);
  field.listen(null);
  if (looking && command !== "cam") {
    looking = false;
    field.look(null);
    closeCamera();
  }
  if (command) return COMMANDS[command](sound);
  field.color(COLORS[turn++ % COLORS.length]);
  wave(1.2);
  field.hold({ words: text });
  return later(5000);
}

if (field && form) {
  form.hidden = false;
  addEventListener("field:gone", () => { form.hidden = true; touched = true; });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = (input.value || input.placeholder).trim();
    touched = true;
    if (text) say(text, true);
    input.value = "";
  });
  input.addEventListener("input", () => {
    touched = true;
    clearTimeout(typing);
    clearTimeout(back);
    // Commands wait for Enter. Anything else is written by the particles while you type.
    typing = setTimeout(() => {
      const text = input.value.trim();
      field.listen(null);
      field.hold(text && !text.startsWith("!") ? { words: text } : null);
    }, 90);
  });
  for (const chip of form.querySelectorAll("[data-say]")) {
    chip.addEventListener("click", () => { touched = true; say(chip.dataset.say, true); });
  }
  const alone = ["!raid", "!spin", "!song", "!clip"];
  const loop = setInterval(() => {
    if (touched) return clearInterval(loop);
    if (field.still || document.hidden || field.shape?.tagName !== "H1") return;
    say(alone[turn++ % alone.length], false);
  }, 9500);
}

// The lights of the stream below are the lights of the page.
addEventListener("lights", ({ detail }) => field?.color(detail));

// Three streams, each wide and then tall. The points build one, it comes alive for a while, and they take it apart.
const streams = document.getElementById("streams");
if (field && streams) {
  const pictures = streams.children.length;
  let turns = 0;
  const order = ["rift", "overworld", "beach"].flatMap((kind) => [[kind, "wide"], [kind, "tall"]]);
  let on = null, coming = 0;
  function leave() {
    clearTimeout(coming);
    const old = on?.root;
    on = null;
    if (!old) return;
    old.classList.remove("sharp");
    setTimeout(() => old.remove(), 400);
  }
  // Ready behind the points first, so nothing pops in once it shows.
  function prepare(side) {
    if (on) return;
    const [kind, shape] = order[side];
    on = stream(kind, shape);
    streams.append(on.root);
  }
  function show(side) {
    prepare(side);
    if (on.root.classList.contains("sharp")) return;
    on.root.classList.add("sharp");
    const now = on;
    coming = setTimeout(() => { if (on === now) now.alert(STREAMS[order[side][0]].alert); }, 900);
  }
  // It goes before the points do.
  streams.addEventListener("field:leave", () => { turns = 0; leave(); });
  setInterval(() => {
    if (document.hidden) return;
    if (field.shape !== streams) {
      turns = 0;
      return leave();
    }
    turns += 1;
    const side = Number(streams.dataset.side ?? 0);
    if (turns === 1) prepare(side);
    if (turns === 3) show(side);
    if (turns < 13 || field.still) return;
    turns = 0;
    leave();
    streams.dataset.side = String((side + 1) % pictures);
    field.refresh();
  }, 600);
}
