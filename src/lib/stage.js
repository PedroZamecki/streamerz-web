// A stream put together from its parts, as OBS does it: the game, the camera, and the real overlay page on top.
// Nothing in it is a recording; every alert and chat line is told to the overlay when it happens.
import { waitAllReady, waitFrame, waitImage } from "./preload.js";

const COMMON = { latestFollower: "", latestSubscriber: "", latestCheerer: "", latestDonator: "" };
const PAPER = { main: "#5b7a68", second: "#b23a24", display: "IM Fell English", hand: "Reenie Beanie", text: "Courier Prime", socials: [], ...COMMON };

const LAYER_IMAGES = {
  "game league": "/images/stage/league.webp",
  "hud league": "/images/stage/league.webp",
  "game minecraft": "/images/stage/minecraft.webp",
  "cam dark": "/images/cameras/dark.webp",
  "cam cozy": "/images/cameras/cozy.webp",
};

export const STREAMS = {
  rift: {
    layers: { wide: ["game league", "cam dark"], tall: ["game league", "cam dark", "hud league"] },
    pages: { wide: [["studio/?style=League"]], tall: [["studio/?style=League"]] },
    settings: { channel: "nyxhollow" },
    chat: [["mossy_toad", "THAT FLASH"], ["kiwi.exe", "ok who taught you that"], ["soupdragon", "baron next pls"]],
    alert: { kind: "raid", user: "GrumpyWaffle", args: { viewers: 214 } },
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
    settings: { ...PAPER, channel: "juniperbean" },
    chat: [],
    alert: { kind: "follow", user: "sandydune" },
  },
};

const element = (name, tag = "div") => Object.assign(document.createElement(tag), { className: name });

/** Builds a stream. `ready` resolves once every overlay page, font and picture has loaded (with a timeout). */
export function stream(kind, side = "wide", chat = STREAMS[kind].chat) {
  const { layers, pages, settings } = STREAMS[kind];
  const root = element(`stream ${kind} ${side}`);
  const imageWaits = [];
  for (const layer of layers[side]) {
    const box = element(layer);
    // Only the middle of the game moves: its bars and maps at the edges are the player's screen, and stay put.
    if (layer.startsWith("game")) box.append(element("depth"));
    if (layer.startsWith("cam")) box.append(element("person"));
    root.append(box);
    if (LAYER_IMAGES[layer]) imageWaits.push(waitImage(LAYER_IMAGES[layer], 3500));
  }
  const lang = document.documentElement.lang;
  const told = chat.map(([user, text, id]) => ({ user, text, id }));
  const start = encodeURIComponent(JSON.stringify({ lang, settings, chat: told }));
  const frames = pages[side].map(([page, place = ""]) => {
    const frame = element(place, "iframe");
    frame.src = `/sets/${page}#${start}`;
    frame.tabIndex = -1;
    frame.setAttribute("aria-hidden", "true");
    frame.ready = waitFrame(frame, 3500);
    root.append(frame);
    return frame;
  });
  const ready = waitAllReady([...imageWaits, ...frames.map((frame) => frame.ready)], 3500);
  const tell = async (message) => {
    for (const frame of frames) {
      await frame.ready;
      frame.contentWindow?.postMessage(message, location.origin);
    }
  };
  const setVisible = (visible) => {
    for (const frame of frames) {
      frame.contentWindow?.dispatchEvent(new CustomEvent("obsSourceVisibleChanged", { detail: { visible } }));
    }
  };
  return {
    root,
    ready,
    setVisible,
    say: (user, text, id) => tell({ line: { user, text, id } }),
    remove: (msgId) => tell({ remove: { msgId } }),
    alert: (alert) => tell({ alert: { platform: "twitch", args: {}, ...alert } }),
  };
}

/** Stages a stream invisibly over the fallback picture and swaps it in all at once when ready. */
export async function revealStream(host, built) {
  built.root.classList.add("stage-staging");
  host.append(built.root);
  await built.ready;
  if (!built.root.isConnected) return;
  for (const child of [...host.children]) {
    if (child !== built.root) child.remove();
  }
  built.root.classList.remove("stage-staging");
}
