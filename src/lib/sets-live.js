// Runs the real overlay pages of a set, one over the other as OBS does. They load when the section is near and
// leave when another set comes, so only one set is ever running.
import { SETS, SET_CAMERAS } from "./sets.js";
import { cameraVideo, closeCamera, openCamera } from "./camera.js";

const section = document.getElementById("sets");
const lang = document.documentElement.lang;
const portuguese = lang.startsWith("pt");
const nobody = portuguese ? "Seu canal" : "Your channel";
const names = ["bia.live", "noodle", "River", "mossy", "duda", "Leo"];
let set = SETS[0].slug;
let scene = "chatting";
let defaults = {};
let ready = false;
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

async function show() {
  if (!ready) return;
  const wanted = set;
  try {
    defaults[wanted] ??= await (await fetch(`/sets/${wanted}/settings.json`)).json();
  } catch { return; }
  if (wanted !== set) return;
  const start = encodeURIComponent(JSON.stringify({ lang, settings: settings() }));
  for (const screen of section.querySelectorAll("[data-screen]")) {
    const tall = screen.dataset.screen === "tall" ? "-vertical" : "";
    const camera = screen.querySelector(".camera");
    camera.hidden = !SCENES[scene].includes("camera");
    camera.querySelector("img").src = `/images/cameras/${SET_CAMERAS[set]}.webp`;
    const pages = SCENES[scene].filter((name) => name !== "camera").map((name) => {
      const frame = document.createElement("iframe");
      frame.src = `/sets/${set}/${name}${tall}#${start}`;
      frame.tabIndex = -1;
      frame.setAttribute("aria-hidden", "true");
      frame.dataset.page = name;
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
  own.addEventListener("click", async () => {
    if (cameraVideo()) return closeCamera();
    const video = await openCamera().catch(() => null);
    own.setAttribute("aria-pressed", String(Boolean(video)));
    for (const place of video ? section.querySelectorAll(".camera") : []) {
      const copy = document.createElement("video");
      copy.muted = copy.playsInline = copy.autoplay = true;
      copy.srcObject = video.srcObject;
      place.append(copy);
    }
  });
  addEventListener("camera:closed", () => {
    own.setAttribute("aria-pressed", "false");
    for (const copy of section.querySelectorAll(".camera video")) copy.remove();
  });
  for (const button of section.querySelectorAll("[data-send]")) {
    button.addEventListener("click", () => {
      sent += 1;
      const user = names[sent % names.length];
      const raid = button.dataset.send === "raid";
      const args = { raid: { viewers: 250 }, cheer: { bits: 500 } }[button.dataset.send] ?? {};
      tell({
        alert: { platform: "twitch", kind: button.dataset.send, user, args },
        settings: raid ? undefined : settings(),
      });
    });
  }
  new IntersectionObserver((entries, watch) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    watch.disconnect();
    ready = true;
    show();
  }, { rootMargin: "300px" }).observe(section);
}
