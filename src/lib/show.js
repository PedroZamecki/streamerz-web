// Starts the particles of a page, and lets chat play with them: somebody does something, the points act it out.
// Left alone it goes from one to the next while it is on the screen.
import { closeCamera, openCamera } from "./camera.js";
import { startField } from "./field.js";

// Building them takes a moment: the page's own words are on screen first.
await new Promise((painted) => { requestAnimationFrame(() => setTimeout(painted)); });

const canvas = document.getElementById("field");
const field = canvas && startField(canvas);
const section = document.getElementById("show");

// A short loop made on the spot; nothing to download. The bars follow what is really playing.
let audio, ear, out;
function song(seconds) {
  audio ??= new AudioContext();
  audio.resume();
  ear ??= new AnalyserNode(audio, { fftSize: 256, smoothingTimeConstant: 0.72 });
  out = new GainNode(audio, { gain: 0.16 });
  out.connect(ear).connect(audio.destination);
  const beat = 60 / 118, start = audio.currentTime + 0.05;
  const play = (type, from, to, at, length, level) => {
    const voice = new OscillatorNode(audio, { type, frequency: from }), gain = new GainNode(audio, { gain: 0 });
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
  out.gain.setValueAtTime(0.16, start + seconds - 0.6);
  out.gain.linearRampToValueAtTime(0, start + seconds);
}
function hush() {
  out?.gain.cancelScheduledValues(0);
  out?.gain.setTargetAtTime(0, audio.currentTime, 0.05);
  // Nothing of it goes on running.
  if (audio) setTimeout(() => { if (section.dataset.act !== "song") audio.suspend(); }, 400);
}

const heard = new Uint8Array(128);
function sound(act, bars) {
  const loud = out && audio.state === "running" && out.gain.value > 0.01;
  if (loud) ear.getByteFrequencyData(heard);
  for (let i = 0; i < bars.length; i += 1) {
    // The same notes go around twice, from the lowest in front to the highest at the back.
    const place = Math.abs(i / bars.length * 2 - 1), beat = Math.exp(-((act * 1.97) % 1) * 3.2);
    const tall = loud ? Math.min(1, heard[Math.floor(2 + (1 - place) ** 1.35 * 70)] / 255 * (0.85 + (1 - place) * 0.6)) ** 1.5
      : 0.1 + 0.5 * Math.abs(Math.sin(place * 11 + act * 2.1) * Math.cos(place * 5 - act * 1.3)) + 0.42 * beat * place * place;
    bars[i] += ((act < 0.6 ? 0.02 : 0.05 + tall * 0.95) - bars[i]) * 0.35;
  }
  return [-act * 2.4, 0];
}

const SLICES = ["#9146ff", "#fafafa", "#1fb141", "#27272a", "#e5173f", "#fafafa", "#12a5b5", "#27272a"];
/** Drawn flat; the points turn it. */
function drawWheel(names) {
  return (pad, { width, height }) => {
    const r = Math.min(width, height) * 0.44, slice = Math.PI / 4;
    pad.translate(width / 2, height / 2);
    names.forEach((name, i) => {
      pad.save();
      pad.rotate(i * slice);
      pad.fillStyle = SLICES[i];
      pad.beginPath();
      pad.moveTo(0, 0);
      pad.arc(0, 0, r, 0.012, slice - 0.012);
      pad.fill();
      pad.rotate(slice / 2);
      pad.fillStyle = SLICES[i] === "#fafafa" ? "#18181b" : "#ffffff";
      let size = r * 0.21;
      do pad.font = `900 ${size}px ${getComputedStyle(document.body).fontFamily}`; while (pad.measureText(name).width > r * 0.68 && (size *= 0.94));
      pad.textAlign = "right";
      pad.textBaseline = "middle";
      pad.fillText(name, r * 0.91, 0);
      pad.restore();
    });
    pad.lineWidth = r * 0.035;
    pad.strokeStyle = "#ffc233";
    pad.beginPath(); pad.arc(0, 0, r, 0, 7); pad.stroke();
    pad.fillStyle = "#ffc233";
    pad.beginPath(); pad.arc(0, 0, r * 0.13, 0, 7); pad.fill();
    // The hand it stops under.
    pad.fillStyle = "#ff3358";
    pad.beginPath(); pad.moveTo(-r * 0.1, -r * 1.135); pad.lineTo(r * 0.1, -r * 1.135); pad.lineTo(0, -r * 1.025); pad.fill();
  };
}

const pump = (part) => Math.exp(-part * 7);
const beating = (act) => { const part = (act * 141 / 60) % 1; return [0, pump(part) + 0.55 * pump((part + 0.74) % 1)]; };
const purple = [145, 70, 255], still = matchMedia("(prefers-reduced-motion: reduce)");

if (field && section) {
  addEventListener("field:gone", () => section.remove());
  const acts = Object.fromEntries(JSON.parse(section.dataset.acts).map((act) => [act.id, act]));
  const cue = section.querySelector(".cue"), so = section.querySelector(".so"), input = section.querySelector("input");
  const keys = [...section.querySelectorAll("[data-act]")], ALONE = ["raid", "song", "wheel", "rose", "words", "train", "heart"];
  const [logo, who, text] = cue.children;
  let next = 0, timer = 0, later = 0, near = false, spins = 0;

  const SCENES = {
    raid: () => ({ model: "crowd", glow: purple }),
    song: () => ({ model: "record", glow: [30, 215, 96], each: sound }),
    rose: () => ({ model: "rose", glow: [255, 40, 80] }),
    heart: () => ({ model: "heart", glow: [255, 30, 60], each: beating }),
    train: () => ({ model: "train", glow: [255, 170, 40], each: (act) => [Math.max(0, act - 0.3) * 5, 0] }),
    words: (words) => ({ words, glow: [80, 160, 255] }),
    wheel() {
      const { prizes, after } = acts.wheel, won = (spins * 3 + 2) % prizes.length;
      spins += 1;
      const end = (won + 0.5) * Math.PI / 4 + Math.PI / 2 - Math.PI * 12;
      later = setTimeout(() => say(so, after.replace("{prize}", prizes[won])), still.matches ? 300 : 6300);
      return { wheel: drawWheel(prizes), glow: [255, 194, 51], each: (act) => [end * (1 - (1 - Math.min(1, Math.max(0, act - 0.9) / 4.6)) ** 3.2), 0] };
    },
  };

  function say(place, words) {
    place.classList.remove("new");
    if (words !== undefined) place.textContent = words;
    void place.offsetWidth;
    place.classList.add("new");
  }

  function show(id, scene, words) {
    clearTimeout(later);
    if (section.dataset.act === "song") hush();
    if (section.dataset.act === "camera" && id !== "camera") closeCamera();
    section.dataset.act = id;
    const act = acts[id];
    if (act.platform) logo.src = `/images/platforms/${act.platform}.svg`; else logo.removeAttribute("src");
    who.textContent = act.who;
    text.textContent = words ?? act.text;
    say(cue);
    so.style.setProperty("--late", "0.9s");
    say(so, act.so);
    so.style.removeProperty("--late");
    for (const key of keys) key.setAttribute("aria-pressed", String(key.dataset.act === id));
    field.play(scene ?? SCENES[id](words ?? act.text));
  }

  // One after the other, until somebody plays; then it waits for them to be done. With reduced motion the first stays.
  function go(after) {
    clearTimeout(timer);
    if (!near || (still.matches && section.dataset.act) || document.hidden || section.dataset.act === "camera" || document.activeElement === input) return;
    timer = setTimeout(() => { show(ALONE[next % ALONE.length]); next += 1; go(8200); }, after);
  }

  for (const key of keys) {
    key.addEventListener("click", async () => {
      const id = key.dataset.act;
      clearTimeout(timer);
      if (id !== "camera") {
        show(id);
        if (id === "song") song(9);
        next = ALONE.indexOf(id) + 1;
        return go(14000);
      }
      if (section.dataset.act === "camera") return closeCamera();
      const video = await openCamera().catch(() => null);
      if (video) show("camera", { video, glow: [120, 160, 255] });
      return go(8000);
    });
  }
  addEventListener("camera:closed", () => {
    if (section.dataset.act !== "camera") return;
    section.dataset.act = "";
    show("words", undefined, acts.camera.who);
    go(5000);
  });
  section.querySelector("form").addEventListener("submit", (event) => {
    event.preventDefault();
    clearTimeout(timer);
    show("words", undefined, input.value.trim() || acts.words.text);
  });
  let typing = 0;
  input.addEventListener("input", () => {
    clearTimeout(timer);
    clearTimeout(typing);
    typing = setTimeout(() => { if (input.value.trim()) show("words", undefined, input.value.trim()); }, 250);
  });
  input.addEventListener("blur", () => go(8000));
  new IntersectionObserver((entries) => {
    near = entries.at(-1).isIntersecting;
    if (!near && section.dataset.act === "song") hush();
    go(section.dataset.act ? 6000 : 0);
  }, { threshold: 0.35 }).observe(section);
  addEventListener("visibilitychange", () => go(4000));
} else section?.remove();
