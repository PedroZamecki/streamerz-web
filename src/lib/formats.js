// "Two formats, one OBS.": the same stream wide and tall, side by side. Both get the same chat and the same alert.
import { STREAMS, stream } from "./stage.js";

const section = document.getElementById("streams");
const KIND = "overworld";
let live = null, near = false, turn = 0, interval = 0;

function tell() {
  if (!live || !near || document.hidden) return;
  const { alert, chat } = STREAMS[KIND], [user, text] = chat[turn % chat.length];
  turn += 1;
  for (const one of live) {
    one.alert(alert);
    one.say(user, text);
  }
}

const syncVisibility = () => {
  if (!live) return;
  const visible = near && !document.hidden;
  for (const one of live) one.setVisible(visible);
};

if (section) {
  new IntersectionObserver((entries) => {
    near = entries.at(-1).isIntersecting;
    section.toggleAttribute("data-near", near);
    syncVisibility();
    if (!near || live) return;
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
  }, { rootMargin: "160px" }).observe(section);
  addEventListener("visibilitychange", syncVisibility);
  addEventListener("pagehide", () => clearInterval(interval));
}
