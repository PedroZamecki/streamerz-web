// Guides published from the Streamerz desktop repository's Markdown. Safe for the browser and the build.

export const DOCS_REPO = "PedroZamecki/streamerz";

/** User-facing docs, in the order the guides index shows them. */
// `name` is for the guides page; `title` and `text` are for search results; the document keeps its own heading.
export const GUIDE_DOCS = [
  { slug: "automation", name: "Automations", path: "docs/AUTOMATION.md", icon: "zap", section: "start",
    title: "Automate your stream without code",
    text: "What to do when a raid, a sub or a chat message arrives, step by step." },
  { slug: "chat", name: "Chat", path: "docs/CHAT.md", icon: "message-square", section: "start",
    title: "One chat for Twitch, YouTube, Kick and TikTok",
    text: "Read, answer and moderate every platform in one window." },
  { slug: "commands", name: "Commands", path: "docs/COMMANDS.md", icon: "terminal", section: "start",
    title: "Chat commands",
    text: "!uptime, !followage, !clip and the others that come ready, and how to change them." },
  { slug: "overlay-api", name: "Overlay code", path: "docs/OVERLAYS.md", icon: "layers", section: "start",
    title: "Make an OBS overlay",
    text: "An overlay is a web page. How it gets chat, alerts and settings from Streamerz." },
  { slug: "sounds", name: "Sounds", path: "docs/SOUNDS.md", icon: "music", section: "start",
    title: "Sounds and sound board",
    text: "Play sounds from alerts, chat and buttons, and pick where they come out." },
  { slug: "voices", name: "Voices", path: "docs/VOICES.md", icon: "mic", section: "start",
    title: "Text to speech for chat and donations",
    text: "Which voices there are, how to install one and how to choose where it plays." },
  { slug: "integrations", name: "Integrations", path: "docs/INTEGRATIONS.md", icon: "plug", section: "connect",
    title: "Connect OBS, Spotify, Discord and more",
    text: "Everything Streamerz talks to besides chat, and how to set each one up." },
  { slug: "tiktok", name: "TikTok", path: "docs/TIKTOK.md", icon: "radio", section: "connect",
    title: "TikTok LIVE chat, gifts and moderation",
    text: "What works by itself on TikTok LIVE and what needs the browser extension." },
  { slug: "mcp", name: "AI assistants", path: "docs/MCP.md", icon: "bot", section: "connect",
    title: "Set up your stream with an AI assistant",
    text: "Connect Claude, Codex or another assistant over MCP and let it build and test." },
  { slug: "scenarios", name: "Testing", path: "docs/SCENARIOS.md", icon: "flask-conical", section: "build",
    title: "Test automations without going live",
    text: "Write a pretend stream once and check your actions against it." },
  { slug: "plugins", name: "Plugins", path: "PLUGINS.md", icon: "puzzle", section: "build",
    title: "Write a plugin",
    text: "Add your own triggers and steps with a small WebAssembly file." },
  { slug: "translate", name: "Translations", path: "LOCALIZATION.md", icon: "languages", section: "build",
    title: "Translate Streamerz",
    text: "One file per language. No code needed." },
  { slug: "reference", name: "Triggers and actions", path: "docs/reference/README.md", icon: "book-open", section: "reference",
    title: "Every trigger and sub-action",
    text: "What each one does, its fields and the variables it gives." },
];

const DOC_SLUGS = {
  "docs/AUTOMATION.md": "automation",
  "docs/CHAT.md": "chat",
  "docs/COMMANDS.md": "commands",
  "docs/OVERLAYS.md": "overlay-api",
  "docs/SOUNDS.md": "sounds",
  "docs/VOICES.md": "voices",
  "docs/INTEGRATIONS.md": "integrations",
  "docs/TIKTOK.md": "tiktok",
  "docs/MCP.md": "mcp",
  "docs/SCENARIOS.md": "scenarios",
  "PLUGINS.md": "plugins",
  "LOCALIZATION.md": "translate",
  "docs/reference/README.md": "reference",
};

const REFERENCE = /^docs\/reference\/(triggers|subactions)\/([a-z0-9-]+)\.md$/;

/** A repository path without a translation suffix: docs/CHAT.pt-BR.md becomes docs/CHAT.md. */
export function sourcePath(path) {
  return path.replace(/\.pt-BR\.md$/, ".md");
}

/** The file holding `path` in `locale`, tried before the English original. */
export function translationPath(path, locale) {
  return locale === "en" ? path : path.replace(/\.md$/, `.${locale}.md`);
}

export function isReferencePage(path) {
  return REFERENCE.test(path);
}

/** The site route for a repository Markdown path, or null when the site doesn't publish it. */
export function guideRoute(path) {
  const source = sourcePath(path);
  if (Object.hasOwn(DOC_SLUGS, source)) return `/guides/${DOC_SLUGS[source]}/`;
  const reference = REFERENCE.exec(source);
  return reference ? `/guides/reference/${reference[1]}/${reference[2]}/` : null;
}

export const rawUrl = (tag, path) => `https://raw.githubusercontent.com/${DOCS_REPO}/${tag}/${path}`;
export const blobUrl = (tag, path) => `https://github.com/${DOCS_REPO}/blob/${tag}/${path}`;

const SEMVER = /^v?(\d+)\.(\d+)\.(\d+)$/;

/** True when `candidate` is strictly newer than `built` (or `built` has no release tag). */
export function isNewerRelease(candidate, built) {
  const next = SEMVER.exec(String(candidate ?? ""));
  if (!next) return false;
  const current = SEMVER.exec(String(built ?? ""));
  if (!current) return true;
  for (let i = 1; i <= 3; i += 1) {
    const diff = Number(next[i]) - Number(current[i]);
    if (diff !== 0) return diff > 0;
  }
  return false;
}
