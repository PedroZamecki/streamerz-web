// Guides published from the Streamerz desktop repository's Markdown. Safe for the browser and the build.

export const DOCS_REPO = "PedroZamecki/streamerz";

/** User-facing docs, in the order the guides index shows them. */
export const GUIDE_DOCS = [
  { slug: "automation", path: "docs/AUTOMATION.md", icon: "zap", section: "start" },
  { slug: "chat", path: "docs/CHAT.md", icon: "message-square", section: "start" },
  { slug: "commands", path: "docs/COMMANDS.md", icon: "terminal", section: "start" },
  { slug: "overlay-api", path: "docs/OVERLAYS.md", icon: "layers", section: "start" },
  { slug: "sounds", path: "docs/SOUNDS.md", icon: "music", section: "start" },
  { slug: "voices", path: "docs/VOICES.md", icon: "mic", section: "start" },
  { slug: "integrations", path: "docs/INTEGRATIONS.md", icon: "plug", section: "connect" },
  { slug: "tiktok", path: "docs/TIKTOK.md", icon: "radio", section: "connect" },
  { slug: "mcp", path: "docs/MCP.md", icon: "bot", section: "connect" },
  { slug: "scenarios", path: "docs/SCENARIOS.md", icon: "flask-conical", section: "build" },
  { slug: "plugins", path: "PLUGINS.md", icon: "puzzle", section: "build" },
  { slug: "translate", path: "LOCALIZATION.md", icon: "languages", section: "build" },
  { slug: "reference", path: "docs/reference/README.md", icon: "book-open", section: "reference" },
];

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
  const doc = GUIDE_DOCS.find((item) => item.path === source);
  if (doc) return `/guides/${doc.slug}/`;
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
