// Starts the particles of a page, and lets chat play with them: somebody does something, the points act it out.
// Left alone it goes from one to the next while it is on the screen.
import { attachCameraVideo, cameraErrorMessage, closeCamera, openCamera } from "./camera.js";
import { isCompactDevice, startField } from "./field.js";
import { iconEl } from "./icons.js";
import { isMusicPlaying, onMusicChange, readSpectrum, startMusic, stopMusic } from "./music.js";
import { startLiteShow } from "./show-lite.js";

// Building them takes a moment: the page's own words are on screen first.
await new Promise((painted) => { requestAnimationFrame(() => setTimeout(painted)); });

const canvas = document.getElementById("field");
const section = document.getElementById("show");
const compact = isCompactDevice();
const field = canvas && startField(canvas);
const stage = field || (compact && section ? startLiteShow(section.querySelector(".shape")) : null);

const heard = new Uint8Array(128);
function sound(act, bars) {
  const loud = isMusicPlaying("show") && readSpectrum(heard);
  for (let i = 0; i < bars.length; i += 1) {
    // The same notes go around twice, from the lowest in front to the highest at the back.
    const place = Math.abs(i / bars.length * 2 - 1), beat = Math.exp(-((act * 1.9) % 1) * 3.2);
    const tall = loud ? Math.min(1, heard[Math.floor(2 + (1 - place) ** 1.35 * 70)] / 255 * (0.9 + (1 - place) * 0.6)) ** 1.4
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

if (stage && section) {
  if (field) addEventListener("field:gone", () => section.remove());
  const acts = Object.fromEntries(JSON.parse(section.dataset.acts).map((act) => [act.id, act]));
  const cue = section.querySelector(".cue"), so = section.querySelector(".so"), input = section.querySelector("input");
  const shapeBox = section.querySelector(".shape");
  const cameraNote = section.querySelector("[data-camera-note]");
  const stopBtn = section.querySelector("[data-stop-music]");
  const keys = [...section.querySelectorAll("[data-act]")], ALONE = ["raid", "song", "wheel", "rose", "words", "train", "heart"];
  const [logo, who, text] = cue.children;
  const portuguese = document.documentElement.lang.startsWith("pt");
  let next = 0, timer = 0, later = 0, near = false, spins = 0;

  const setCameraNote = (message = "") => {
    if (!cameraNote) return;
    cameraNote.textContent = message;
    cameraNote.hidden = !message;
  };
  const clearCameraPreview = () => {
    shapeBox?.querySelector(".camera-stage")?.remove();
  };
  const mountCameraPreview = (stream) => {
    if (!shapeBox) return;
    clearCameraPreview();
    const frame = document.createElement("div");
    frame.className = "camera-stage";
    attachCameraVideo(frame, stream);
    const stop = document.createElement("button");
    stop.type = "button";
    stop.className = "camera-stop";
    const label = portuguese ? "Parar câmera" : "Stop camera";
    stop.setAttribute("aria-label", label);
    stop.title = label;
    stop.append(iconEl("x", 16));
    stop.addEventListener("click", () => closeCamera());
    frame.append(stop);
    shapeBox.append(frame);
  };

  const syncMusicUi = () => {
    const active = isMusicPlaying("show");
    if (stopBtn) stopBtn.hidden = !active;
  };
  onMusicChange(syncMusicUi);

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
    setCameraNote("");
    if (id !== "song") stopMusic("show");
    if (id !== "camera") clearCameraPreview();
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
    stage.play(scene ?? SCENES[id](words ?? act.text));
  }

  // One after the other, until somebody plays; then it waits for them to be done.
  // Never auto-advances while the visitor is actively listening to the song or using their camera.
  function go(after) {
    clearTimeout(timer);
    if (!near || (still.matches && section.dataset.act) || document.hidden || section.dataset.act === "camera" || isMusicPlaying("show") || document.activeElement === input) return;
    timer = setTimeout(() => { show(ALONE[next % ALONE.length]); next += 1; go(8200); }, after);
  }

  stopBtn?.addEventListener("click", () => {
    stopMusic("show");
    go(8000);
  });

  for (const key of keys) {
    key.addEventListener("click", async () => {
      const id = key.dataset.act;
      clearTimeout(timer);
      if (id === "song") {
        if (section.dataset.act === "song" && isMusicPlaying("show")) {
          stopMusic("show");
          return go(8000);
        }
        show("song");
        startMusic("show");
        next = ALONE.indexOf("song") + 1;
        return;
      }
      if (id !== "camera") {
        show(id);
        next = ALONE.indexOf(id) + 1;
        return go(14000);
      }
      if (section.dataset.act === "camera") return closeCamera();
      setCameraNote("");
      try {
        const video = await openCamera();
        mountCameraPreview(video.srcObject);
        show("camera", { blank: true, glow: [120, 160, 255] });
      } catch (err) {
        setCameraNote(cameraErrorMessage(err));
      }
      return go(8000);
    });
  }
  addEventListener("camera:closed", () => {
    clearCameraPreview();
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
    stage.setActive?.(near);
    if (!near) stopMusic("show");
    go(section.dataset.act ? 6000 : 0);
  }, { threshold: 0.25 }).observe(section);
  addEventListener("visibilitychange", () => {
    if (document.hidden) stopMusic("show");
    else go(4000);
  });
} else section?.remove();
