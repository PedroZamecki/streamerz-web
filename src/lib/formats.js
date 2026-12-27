// "Two formats, one OBS.": the same stream wide and tall, side by side. Both get the same chat and the same alert.
import { isPhoneViewport, whenScrollSettles } from "./idle-mount.js";
import { STREAMS, stream } from "./stage.js";

const section = document.getElementById("streams");
const KIND = "overworld";
const SENDERS = ["tofu_wizard", "mossy_toad", "kiwi.exe", "soupdragon", "lampgoblin", "beetlejam"];
let live = null, near = false, turn = 0, interval = 0, sent = 0;

function ensureLive() {
  if (live) return live;
  const places = [...section.querySelectorAll("[data-side]")];
  live = places.map((place) => stream(KIND, place.dataset.side));
  for (const [i, place] of places.entries()) {
    live[i].root.classList.add("stage-staging");
    place.append(live[i].root);
  }
  // Wait until BOTH wide and tall formats finish loading before revealing them together.
  Promise.all(live.map((one) => one.ready)).then(() => {
    for (const [i, place] of places.entries()) {
      for (const child of [...place.children]) if (child !== live[i].root) child.remove();
      live[i].root.classList.remove("stage-staging");
    }
    syncVisibility();
    setTimeout(tell, 1200);
    interval = setInterval(tell, 11_000);
  });
  return live;
}

function sendBoth(alert, user, text) {
  const pair = ensureLive();
  for (const one of pair) {
    if (alert) one.alert(alert);
    if (user && text) one.say(user, text);
  }
}

function tell() {
  if (!live || !near || document.hidden) return;
  const { alert, chat } = STREAMS[KIND], [user, text] = chat[turn % chat.length];
  turn += 1;
  sendBoth(alert, user, text);
}

const syncVisibility = () => {
  if (!live) return;
  const visible = near && !document.hidden;
  for (const one of live) one.setVisible(visible);
};

if (section) {
  let cancelMount = () => {};
  const phone = isPhoneViewport();
  new IntersectionObserver((entries) => {
    near = entries.at(-1).isIntersecting;
    section.toggleAttribute("data-near", near);
    syncVisibility();
    cancelMount();
    if (!near || live) return;
    cancelMount = whenScrollSettles(() => {
      if (!near || live || document.hidden) return;
      ensureLive();
    }, 240, phone);
  }, phone ? { threshold: 0.15 } : { rootMargin: "160px" }).observe(section);

  for (const button of section.querySelectorAll("[data-stream-send]")) {
    button.addEventListener("click", () => {
      cancelMount();
      const kind = button.dataset.streamSend;
      const user = SENDERS[sent % SENDERS.length];
      sent += 1;
      const args = { raid: { viewers: 120 + sent * 14 }, cheer: { bits: 250 * ((sent % 4) + 1) } }[kind] ?? {};
      const [, text] = STREAMS[KIND].chat[sent % STREAMS[KIND].chat.length];
      sendBoth({ kind, user, args }, user, text);
    });
  }

  addEventListener("visibilitychange", syncVisibility);
  addEventListener("pagehide", () => clearInterval(interval));
}
