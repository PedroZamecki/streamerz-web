// One chat: lines from the four platforms keep arriving in the same list while it is on the screen.
const feed = document.getElementById("feed");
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
  let next = 0, timer = 0, near = false;
  const add = () => {
    const [platform, user, text] = lines[next % lines.length];
    next += 1;
    const row = document.createElement("li");
    const logo = Object.assign(new Image(), { src: `/images/platforms/${platform}.svg`, alt: "" });
    row.append(logo, Object.assign(document.createElement("b"), { textContent: user }), text);
    feed.append(row);
    while (feed.childElementCount > 5) feed.firstChild.remove();
  };
  const go = () => {
    clearTimeout(timer);
    if (!near || document.hidden) return;
    add();
    timer = setTimeout(go, 420 + (next * 577) % 1100);
  };
  for (let i = 0; i < 5; i += 1) add();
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
