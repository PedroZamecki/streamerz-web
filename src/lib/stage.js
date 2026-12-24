// A stream put together from its parts, as OBS does it: the game, the camera, and the real overlay page on top.
// Nothing in it is a recording; every alert and chat line is told to the overlay when it happens.
const COMMON = { latestFollower: "", latestSubscriber: "", latestCheerer: "", latestDonator: "" };
const BEACH = { channel: "captain_noot", main: "#5b7a68", second: "#b23a24", display: "IM Fell English", hand: "Reenie Beanie", text: "Courier Prime", socials: [], ...COMMON };

export const STREAMS = {
  rift: {
    layers: { wide: ["game league", "cam dark"], tall: ["game league", "cam dark", "hud league"] },
    pages: { wide: [["studio/?style=League"]], tall: [["studio/?style=League"]] },
    settings: { channel: "nyxhollow" },
    chat: [["mossy_toad", "THAT FLASH"], ["kiwi.exe", "ok who taught you that"], ["soupdragon", "baron next pls"]],
    alert: { kind: "raid", user: "GrumpyWaffle", args: { viewers: 250 } },
  },
  overworld: {
    layers: { wide: ["game minecraft", "cam cozy"], tall: ["game minecraft", "cam cozy"] },
    pages: { wide: [["studio/?style=Minecraft"]], tall: [["studio/?style=Minecraft"]] },
    settings: { channel: "juniperbean" },
    chat: [["lampgoblin", "bring a torch this time"], ["ohnoezra", "what was that noise"], ["beetlejam", "diamonds or we riot"]],
    alert: { kind: "gift", user: "tofu_wizard" },
  },
  // The streamer alone in the room: everything else on it is asked for.
  desk: {
    layers: { wide: ["cam cozy"], tall: ["cam cozy"] },
    pages: { wide: [["naturalist/chat", "notes"], ["naturalist/alerts", "post"]], tall: [["naturalist/chat-vertical", "notes"], ["naturalist/alerts-vertical", "post"]] },
    settings: { ...BEACH, channel: "juniperbean" },
    chat: [],
    alert: { kind: "follow", user: "sandydune" },
  },
  beach: {
    layers: { wide: ["game beach"], tall: ["game beach"] },
    pages: { wide: [["naturalist/chat", "notes"], ["naturalist/alerts", "post"]], tall: [["naturalist/chat-vertical", "notes"], ["naturalist/alerts-vertical", "post"]] },
    settings: BEACH,
    chat: [["pickle_rick0", "the WATER"], ["sandydune", "is that a turtle behind you"], ["bento.box", "sunscreen!!!"]],
    alert: { kind: "follow", user: "sandydune" },
  },
};

const element = (name, tag = "div") => Object.assign(document.createElement(tag), { className: name });

/** Builds a stream. `say`, `alert` and `remove` reach the overlay inside it. */
export function stream(kind, side = "wide", chat = STREAMS[kind].chat) {
  const { layers, pages, settings } = STREAMS[kind];
  const root = element(`stream ${kind} ${side}`);
  for (const layer of layers[side]) {
    const box = element(layer);
    // Only the middle of the game moves: its bars and maps at the edges are the player's screen, and stay put.
    if (layer.startsWith("game")) box.append(element("depth"));
    if (layer.startsWith("cam")) box.append(element("person"));
    root.append(box);
  }
  const lang = document.documentElement.lang;
  const told = chat.map(([user, text, id]) => ({ user, text, id }));
  const start = encodeURIComponent(JSON.stringify({ lang, settings, chat: told }));
  const frames = pages[side].map(([page, place = ""]) => {
    const frame = element(place, "iframe");
    frame.src = `/sets/${page}#${start}`;
    frame.tabIndex = -1;
    frame.setAttribute("aria-hidden", "true");
    frame.ready = new Promise((done) => { frame.addEventListener("load", done, { once: true }); });
    root.append(frame);
    return frame;
  });
  const tell = async (message) => {
    for (const frame of frames) {
      await frame.ready;
      frame.contentWindow?.postMessage(message, location.origin);
    }
  };
  return {
    root,
    say: (user, text, id) => tell({ line: { user, text, id } }),
    remove: (msgId) => tell({ remove: { msgId } }),
    alert: (alert) => tell({ alert: { platform: "twitch", args: {}, ...alert } }),
  };
}
