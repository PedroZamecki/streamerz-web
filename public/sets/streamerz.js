// Stands in for Streamerz, so an overlay page runs on the website. The home page sends the settings, the
// language and the sample alerts; the chat is made up here.
(() => {
  const start = JSON.parse(decodeURIComponent(location.hash.slice(1)) || "{}");
  const changed = [];
  const alerted = [];
  const chats = {
    en: [["bia.live", "first!! made it"], ["Leo", "what are we playing today?"], ["ana_plays", "this overlay is gorgeous, who made it?"],
      ["noodle", "hahahaha"], ["duda", "hi everyone, just got home from work"], ["River", "good evening chat"],
      ["mossy", "that bird is watching me"], ["tim", "one more round pleeease"]],
    pt: [["bia.live", "boaa, cheguei!!"], ["Leo", "qual o jogo de hoje?"], ["ana_plays", "esse overlay tá lindo demais, quem fez?"],
      ["noodle", "kkkkkkkk"], ["duda", "oi gente, acabei de chegar do trabalho"], ["River", "salve salve"],
      ["mossy", "esse pássaro tá me olhando"], ["tim", "só mais uma, por favorzinho"]],
  };
  const colors = ["#ff69b4", "#1e90ff", "#8a2be2", "#ff4500", "#2e8b57", "#daa520", "#5f9ea0", "#b22222"];
  const element = (tag, name, text = "") => Object.assign(document.createElement(tag), { className: name, textContent: text });

  window.streamerz = {
    lang: start.lang || "en",
    testing: true,
    settings: { ...start.settings, volume: 0 },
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
    chat(tell) {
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

  addEventListener("message", ({ origin, data }) => {
    if (origin !== location.origin || !data) return;
    if (data.settings) {
      Object.assign(window.streamerz.settings, data.settings, { volume: 0 });
      for (const tell of changed) tell(window.streamerz.settings);
    }
    if (data.alert) for (const tell of alerted) tell(data.alert);
  });
})();
