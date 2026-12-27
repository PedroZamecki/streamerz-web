// Runs the real overlay pages of a set, one over the other as OBS does. They load when the section is near and
// leave when another set comes, so only one set is ever running.
import { SETS, SET_CAMERAS } from "./sets.js";
import { attachCameraVideo, cameraErrorMessage, cameraStream, cameraVideo, closeCamera, openCamera } from "./camera.js";

const section = document.getElementById("sets");
const lang = document.documentElement.lang;
const portuguese = lang.startsWith("pt");
const nobody = portuguese ? "Seu canal" : "Your channel";
const names = ["bia.live", "noodle", "River", "mossy", "duda", "Leo"];
let set = SETS[0].slug;
let scene = "chatting";
let defaults = {};
let cameras = {};
let loud = false;
let ready = false;
let near = false;
let sent = 0;

const SCENES = {
  starting: ["background", "starting", "alerts"],
  chatting: ["background", "camera", "frame", "chat", "labels", "alerts"],
  brb: ["background", "brb", "alerts"],
  ending: ["background", "ending", "alerts"],
};

function settings() {
  const channel = section.querySelector("#set-name").value.trim();
  const handle = channel.toLowerCase().replace(/[^\p{L}\p{N}_.]+/gu, "") || (portuguese ? "seucanal" : "yourchannel");
  return {
    ...defaults[set],
    channel: channel || nobody,
    socials: [{ platform: "Twitch", handle: "@" + handle }, { platform: "Instagram", handle: "@" + handle }],
    latestFollower: names[sent % names.length],
    latestSubscriber: "ana_plays",
  };
}

const frames = () => [...section.querySelectorAll("iframe")];
const tell = (message) => { for (const frame of frames()) frame.contentWindow?.postMessage(message, location.origin); };

// The pages of a set rest out of sight as they do in OBS when their source is hidden: they listen for OBS's own event.
const rest = (frame) => frame.contentWindow?.dispatchEvent(new CustomEvent("obsSourceVisibleChanged", { detail: { visible: near && !document.hidden } }));
const narrow = matchMedia("(width < 48rem)");
const activeScreens = () => [...section.querySelectorAll("[data-screen]")].filter((screen) => !(narrow.matches && screen.dataset.screen === "tall"));

async function show() {
  if (!ready) return;
  const wanted = set;
  try {
    if (!cameras[wanted]) {
      const [own, { scenes }] = await Promise.all(["settings", "scenes"].map(async (name) => (await fetch(`/sets/${wanted}/${name}.json`)).json()));
      const { camera: wide, verticalCamera: tall } = scenes.find(({ name }) => name === "Just Chatting");
      defaults[wanted] = own;
      cameras[wanted] = { wide, tall };
    }
  } catch { return; }
  if (wanted !== set) return;
  const start = encodeURIComponent(JSON.stringify({ lang, settings: settings(), loud }));
  const shown = new Set(activeScreens());
  for (const screen of section.querySelectorAll("[data-screen]")) {
    if (!shown.has(screen)) {
      for (const old of screen.querySelectorAll("iframe")) old.remove();
      continue;
    }
    const tall = screen.dataset.screen === "tall" ? "-vertical" : "";
    const camera = screen.querySelector(".camera");
    const { x, y, w, h } = cameras[set][screen.dataset.screen], [width, height] = tall ? [1080, 1920] : [1920, 1080];
    camera.hidden = !SCENES[scene].includes("camera");
    Object.assign(camera.style, { left: `${x / width * 100}%`, top: `${y / height * 100}%`, width: `${w / width * 100}%`, height: `${h / height * 100}%` });
    camera.querySelector("img").src = `/images/cameras/${SET_CAMERAS[set]}.webp`;
    const pages = SCENES[scene].filter((name) => name !== "camera").map((name) => {
      const frame = document.createElement("iframe");
      frame.src = `/sets/${set}/${name}${tall}#${start}`;
      frame.tabIndex = -1;
      frame.allow = "autoplay";
      frame.setAttribute("aria-hidden", "true");
      frame.dataset.page = name;
      frame.addEventListener("load", () => rest(frame));
      return frame;
    });
    for (const old of screen.querySelectorAll("iframe")) old.remove();
    screen.append(...pages);
  }
  section.dataset.set = set;
}

function press(buttons, chosen) {
  for (const button of buttons) button.setAttribute("aria-pressed", String(button === chosen));
}

if (section) {
  const tabs = section.querySelectorAll("button[data-set]");
  for (const tab of tabs) {
    tab.addEventListener("click", () => {
      set = tab.dataset.set;
      press(tabs, tab);
      ready = true;
      show();
    });
  }
  const scenes = section.querySelectorAll("[data-scene]");
  for (const button of scenes) {
    button.addEventListener("click", () => {
      scene = button.dataset.scene;
      press(scenes, button);
      ready = true;
      show();
    });
  }
  section.querySelector("#set-name").addEventListener("input", () => tell({ settings: settings() }));
  // The visitor's own camera takes the place of the sample one, in both canvases.
  const own = section.querySelector("[data-own-camera]");
  const cameraNote = section.querySelector("[data-camera-note]");
  const setCameraNote = (message = "") => {
    if (!cameraNote) return;
    cameraNote.textContent = message;
    cameraNote.hidden = !message;
  };
  const syncCamera = () => {
    const stream = cameraStream();
    for (const place of section.querySelectorAll(".camera")) {
      if (stream) attachCameraVideo(place, stream);
      else for (const copy of place.querySelectorAll("video")) copy.remove();
    }
  };
  own.addEventListener("click", async () => {
    setCameraNote("");
    if (cameraVideo()) return closeCamera();
    try {
      await openCamera();
      own.setAttribute("aria-pressed", "true");
      syncCamera();
    } catch (err) {
      own.setAttribute("aria-pressed", "false");
      setCameraNote(cameraErrorMessage(err));
    }
  });
  addEventListener("camera:closed", () => {
    own.setAttribute("aria-pressed", "false");
    syncCamera();
  });
  // Quiet until asked. Both canvases show an alert, one of them is heard.
  const speaker = section.querySelector("[data-loud]");
  speaker.addEventListener("click", () => {
    loud = !loud;
    speaker.setAttribute("aria-pressed", String(loud));
    tell({ loud });
    if (loud) section.querySelector("[data-send]").click();
  });
  for (const button of section.querySelectorAll("[data-send]")) {
    button.addEventListener("click", () => {
      sent += 1;
      const user = names[sent % names.length];
      const raid = button.dataset.send === "raid";
      const args = { raid: { viewers: 214 }, cheer: { bits: 500 } }[button.dataset.send] ?? {};
      tell({
        alert: { platform: "twitch", kind: button.dataset.send, user, args },
        settings: raid ? undefined : settings(),
      });
    });
  }
  new IntersectionObserver((entries) => {
    near = entries.at(-1).isIntersecting;
    for (const frame of frames()) rest(frame);
    if (!near || ready) return;
    ready = true;
    show();
  }, { rootMargin: "300px" }).observe(section);
  narrow.addEventListener("change", () => { if (ready) show(); });
  addEventListener("visibilitychange", () => { for (const frame of frames()) rest(frame); });
}
