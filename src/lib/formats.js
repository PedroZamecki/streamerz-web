// "Two formats, one OBS.": the same stream wide and tall, side by side. Both get the same chat and the same alert.
import { STREAMS, stream } from "./stage.js";

const section = document.getElementById("streams");
const KIND = "overworld";
let live = null, near = false, turn = 0;

function tell() {
  if (!near || document.hidden) return;
  const { alert, chat } = STREAMS[KIND], [user, text] = chat[turn % chat.length];
  turn += 1;
  for (const one of live) {
    one.alert(alert);
    one.say(user, text);
  }
}

if (section) {
  new IntersectionObserver((entries) => {
    near = entries.at(-1).isIntersecting;
    section.toggleAttribute("data-near", near);
    if (!near || live) return;
    live = [...section.querySelectorAll("[data-side]")].map((place) => {
      const one = stream(KIND, place.dataset.side);
      place.replaceChildren(one.root);
      return one;
    });
    setTimeout(tell, 1200);
    setInterval(tell, 11_000);
  }, { rootMargin: "160px" }).observe(section);
}
