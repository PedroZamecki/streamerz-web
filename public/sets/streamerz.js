// Stands in for Streamerz, so an overlay page runs on the website. The home page sends the settings, the
// language and the sample alerts; the chat is made up here.
(() => {
  const start = JSON.parse(decodeURIComponent(location.hash.slice(1)) || "{}");
  const changed = [];
  // Quiet, until the visitor turns the sound on; then the wide canvas is the one that is heard.
  let loud = start.loud;
  const volume = () => (loud && !location.pathname.includes("-vertical") ? 45 : 0);
  const alerted = [];
  const chats = {
    en: [["bia.live", "first!! made it"], ["Leo", "what are we playing today?"], ["ana_plays", "this overlay is gorgeous, who made it?"],
      ["noodle", "hahahaha"], ["duda", "hi everyone, just got home from work"], ["River", "good evening chat"],
      ["mossy", "that bird is watching me"], ["tim", "one more round pleeease"]],
    pt: [["bia.live", "boaa, cheguei!!"], ["Leo", "qual o jogo de hoje?"], ["ana_plays", "esse overlay tá lindo demais, quem fez?"],
      ["noodle", "kkkkkkkk"], ["duda", "oi gente, acabei de chegar do trabalho"], ["River", "salve salve"],
      ["mossy", "esse pássaro tá me olhando"], ["tim", "só mais uma, por favorzinho"]],
  };
  // The page says every line itself when it sends its own chat, even an empty one.
  const own = start.chat;
  const chatting = [];
  const colors = ["#ff69b4", "#1e90ff", "#8a2be2", "#ff4500", "#2e8b57", "#daa520", "#5f9ea0", "#b22222"];
  const element = (tag, name, text = "") => Object.assign(document.createElement(tag), { className: name, textContent: text });

  window.streamerz = {
    // The website waits for a page's load, fonts and pictures from outside (src/lib/preload.js).
    ready: new Promise((resolve) => addEventListener("load", () => resolve(), { once: true })),
    waitFor: (work) => work,
    lang: start.lang || "en",
    // Test lines fade by themselves in some overlays; a page that speaks for itself keeps its own.
    testing: !own,
    settings: { ...start.settings, volume: volume() },
    onSettings(tell) { changed.push(tell); tell(this.settings); },
    alerts(tell) { alerted.push(tell); },
    log(text) { console.warn(text); },
    set: async () => {},
    logo: (brand) => `../icons/${brand}.svg`,
    icon: (name) => `../icons/${name}.svg`,
    line({ user, text, color, userId }) {
      const line = element("div", "sz-line");
      const head = element("span", "sz-head");
      const name = element("span", "sz-name", user);
      name.style.color = color;
      head.append(name);
      line.append(head, element("span", "sz-text", text));
      line.dataset.user = "twitch:" + userId;
      return line;
    },
    on() {},
    control() {},
    chat(tell, { removed } = {}) {
      chatting.push({ tell, removed });
      if (own) return own.forEach(speak);
      const lines = chats[this.lang.slice(0, 2)] ?? chats.en;
      let next = 0;
      const say = () => {
        const [user, text] = lines[next % lines.length];
        tell({ user, text, color: colors[next % lines.length], userId: String(next % lines.length), platform: "twitch" });
        next += 1;
      };
      for (let i = 0; i < 4; i += 1) say();
      setInterval(() => { if (!document.hidden) say(); }, 3800);
    },
  };

  let spoken = 0;
  function speak({ user, text, id = "own" + spoken, platform = "twitch" }) {
    const color = colors[spoken % colors.length];
    spoken += 1;
    for (const { tell } of chatting) tell({ user, text, color, userId: user, msgId: id, platform });
  }

  addEventListener("message", ({ origin, data }) => {
    if (origin !== location.origin || !data) return;
    if ("loud" in data) loud = data.loud;
    if (data.settings || "loud" in data) {
      Object.assign(window.streamerz.settings, data.settings, { volume: volume() });
      for (const tell of changed) tell(window.streamerz.settings);
    }
    if (data.line) speak(data.line);
    if (data.remove) for (const { removed } of chatting) removed?.({ platform: "twitch", ...data.remove });
    if (data.alert) for (const tell of alerted) tell(data.alert);
  });
})();
