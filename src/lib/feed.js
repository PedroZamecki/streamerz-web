// One chat: lines from the four platforms keep arriving in the same list while it is on the screen.
// Visitors can filter by platform, reply right into the feed, and moderate (delete) any line.
import { iconEl } from "./icons.js";
import { isScrolling } from "./idle-mount.js";

const feed = document.getElementById("feed");
const box = feed?.closest(".feed-box");
const LINES = {
  en: [["twitch", "mossy_toad", "ok who let the raven in"], ["kick", "kiwi.exe", "THE COIN SPINS"], ["youtube", "soupdragon", "that frame is real gold??"], ["tiktok", "tofu_wizard", "first time here, hi"],
    ["twitch", "GrumpyWaffle", "bringing my friends"], ["youtube", "left shoe", "made it before the ads"], ["tiktok", "lampgoblin", "sent a rose"], ["kick", "ohnoezra", "do the wheel again"], ["twitch", "pixelpaula", "good evening everyone"],
    ["tiktok", "turnip lord", "is this live"], ["kick", "wetsock99", "yes it is live"], ["youtube", "beetlejam", "my cat is watching too"]],
  pt: [["twitch", "mossy_toad", "quem deixou o corvo entrar"], ["kick", "kiwi.exe", "A MOEDA GIRA"], ["youtube", "soupdragon", "essa moldura é de ouro??"], ["tiktok", "tofu_wizard", "primeira vez aqui, oi"],
    ["twitch", "GrumpyWaffle", "trouxe meus amigos"], ["youtube", "left shoe", "cheguei antes do anúncio"], ["tiktok", "lampgoblin", "mandou uma rosa"], ["kick", "ohnoezra", "gira a roleta de novo"], ["twitch", "pixelpaula", "boa noite gente"],
    ["tiktok", "turnip lord", "isso é ao vivo"], ["kick", "wetsock99", "é sim"], ["youtube", "beetlejam", "meu gato tá vendo também"]],
};

if (feed) {
  const lines = LINES[document.documentElement.lang.slice(0, 2)] ?? LINES.en;
  const youName = box?.dataset.feedYou || "You";
  const deleteLabel = box?.dataset.feedDelete || "Delete message";
  let next = 0, timer = 0, near = false, activePlatform = "all";

  const makeRow = (platform, user, text, own = false) => {
    const row = document.createElement("li");
    row.dataset.platform = platform;
    if (own) row.className = "own";
    const logo = Object.assign(new Image(), { src: `/images/platforms/${platform}.svg`, alt: "" });
    const author = Object.assign(document.createElement("b"), { textContent: user });
    const msg = Object.assign(document.createElement("span"), { className: "feed-msg", textContent: text });
    const del = document.createElement("button");
    del.type = "button";
    del.className = "feed-mod";
    del.setAttribute("aria-label", deleteLabel);
    del.title = deleteLabel;
    del.append(iconEl("trash-2", 14));
    del.addEventListener("click", () => {
      row.remove();
      if (feed.childElementCount < 5) add();
    });
    row.append(logo, author, msg, del);
    return row;
  };

  const pickNext = () => {
    for (let i = 0; i < lines.length; i += 1) {
      const candidate = lines[(next + i) % lines.length];
      if (activePlatform === "all" || candidate[0] === activePlatform) {
        next = (next + i + 1) % lines.length;
        return candidate;
      }
    }
    return lines[next++ % lines.length];
  };

  const add = () => {
    const [platform, user, text] = pickNext();
    feed.append(makeRow(platform, user, text));
    while (feed.childElementCount > 5) feed.firstChild.remove();
  };

  const refill = () => {
    feed.replaceChildren();
    for (let i = 0; i < 5; i += 1) add();
  };

  const go = () => {
    clearTimeout(timer);
    if (!near || document.hidden) return;
    if (isScrolling(220)) {
      timer = setTimeout(go, 260);
      return;
    }
    add();
    timer = setTimeout(go, 420 + (next * 577) % 1100);
  };

  for (const pill of box?.querySelectorAll("[data-platform]") ?? []) {
    pill.addEventListener("click", () => {
      activePlatform = pill.dataset.platform;
      for (const other of box.querySelectorAll("[data-platform]")) {
        other.setAttribute("aria-pressed", String(other === pill));
      }
      refill();
    });
  }

  const form = box?.querySelector(".feed-reply");
  const input = form?.querySelector("input");
  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    const platform = activePlatform === "all" ? "twitch" : activePlatform;
    feed.append(makeRow(platform, youName, text, true));
    while (feed.childElementCount > 5) feed.firstChild.remove();
    input.value = "";
  });

  refill();
  new IntersectionObserver((entries) => { near = entries.at(-1).isIntersecting; go(); }).observe(feed);
  addEventListener("visibilitychange", go);
}

// Pause the passing marquee whenever it leaves the screen or the tab is hidden.
const findSection = document.querySelector(".find");
if (findSection) {
  let findNear = false;
  const syncFind = () => findSection.toggleAttribute("data-near", findNear && !document.hidden);
  new IntersectionObserver((entries) => {
    findNear = entries.at(-1).isIntersecting;
    syncFind();
  }, { rootMargin: "160px" }).observe(findSection);
  addEventListener("visibilitychange", syncFind);
}
