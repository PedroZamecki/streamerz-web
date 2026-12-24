// Build-time source for the guides: the Markdown of the latest Streamerz release, read from one
// GitHub zip download (cached in node_modules/.cache). Set STREAMERZ_DOCS_DIR to a local checkout
// to build from it instead, and STREAMERZ_DOCS_REF to pin a tag or branch.
import { unzipSync, strFromU8 } from "fflate";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { DOCS_REPO, GUIDE_DOCS, guideRoute, isReferencePage, translationPath } from "./guides.js";

const CACHE = path.resolve("node_modules/.cache/streamerz-docs");

// Translations kept in this repository until they land upstream. Upstream files win.
const bundled = Object.fromEntries(
  Object.entries(import.meta.glob("../guides/**/*.md", { query: "?raw", import: "default", eager: true }))
    .map(([file, text]) => [file.slice("../guides/".length), text]),
);

let loading;
export function loadDocs() {
  loading ??= load();
  return loading;
}

async function latestTag() {
  const response = await fetch(`https://github.com/${DOCS_REPO}/releases/latest`, {
    redirect: "manual",
    signal: AbortSignal.timeout(10_000),
  });
  const tag = /\/releases\/tag\/(v?\d+\.\d+\.\d+)$/.exec(response.headers.get("location") ?? "")?.[1];
  if (!tag) throw new Error(`no latest release (HTTP ${response.status})`);
  return tag;
}

async function fromDirectory(root, ref) {
  const files = new Map();
  async function walk(dir) {
    for (const entry of await readdir(path.join(root, dir), { withFileTypes: true })) {
      const rel = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (rel === "docs" || rel.startsWith("docs/")) await walk(rel);
      } else if (guideRoute(rel)) {
        files.set(rel, await readFile(path.join(root, rel), "utf8"));
      }
    }
  }
  await walk("");
  return { tag: ref, files };
}

async function fromGitHub(tag) {
  const zipFile = path.join(CACHE, `${tag}.zip`);
  let zip = await readFile(zipFile).catch(() => null);
  if (!zip) {
    const response = await fetch(`https://codeload.github.com/${DOCS_REPO}/zip/refs/tags/${tag}`, {
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) throw new Error(`docs download failed (HTTP ${response.status})`);
    zip = Buffer.from(await response.arrayBuffer());
    await mkdir(CACHE, { recursive: true });
    await writeFile(zipFile, zip);
  }
  const inRepo = (name) => name.slice(name.indexOf("/") + 1);
  const entries = unzipSync(new Uint8Array(zip), { filter: (file) => guideRoute(inRepo(file.name)) !== null });
  const files = new Map();
  for (const [name, data] of Object.entries(entries)) files.set(inRepo(name), strFromU8(data));
  return { tag, files };
}

async function cachedTag() {
  const names = await readdir(CACHE).catch(() => []);
  return names.filter((name) => /^v?\d+\.\d+\.\d+\.zip$/.test(name))
    .map((name) => name.slice(0, -4))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .at(-1);
}

async function load() {
  const dir = process.env.STREAMERZ_DOCS_DIR;
  if (dir) return withBundled(await fromDirectory(path.resolve(dir), process.env.STREAMERZ_DOCS_REF || "main"));
  try {
    return withBundled(await fromGitHub(process.env.STREAMERZ_DOCS_REF || await latestTag()));
  } catch (error) {
    const cached = await cachedTag();
    if (cached) {
      console.warn(`[guides] ${error.message}; using cached Streamerz ${cached} docs`);
      return withBundled(await fromGitHub(cached));
    }
    if (process.env.CI) throw new Error("[guides] cannot load Streamerz docs", { cause: error });
    console.warn(`[guides] ${error.message}; guides will link to GitHub`);
    return withBundled({ tag: null, files: new Map() });
  }
}

function withBundled(source) {
  return { ...source, bundled };
}

/**
 * The best file for `docPath` in `locale`: an upstream translation, then one bundled here,
 * then the English original. Returns null when the release doesn't have the doc.
 */
export function readDoc(source, docPath, locale) {
  if (!source.files.has(docPath)) return null;
  const translated = translationPath(docPath, locale);
  if (translated !== docPath) {
    if (source.files.has(translated)) return { file: translated, markdown: source.files.get(translated), lang: locale, bundled: false };
    if (Object.hasOwn(source.bundled, translated)) {
      return { file: translated, markdown: source.bundled[translated], lang: locale, bundled: true };
    }
  }
  return { file: docPath, markdown: source.files.get(docPath), lang: "en", bundled: false };
}

/** Every published guide in the release: the listed docs, then each reference page. */
export function guidePaths(source) {
  const listed = GUIDE_DOCS.map((doc) => doc.path).filter((docPath) => source.files.has(docPath));
  const reference = [...source.files.keys()].filter(isReferencePage).sort();
  return [...listed, ...reference];
}

/** How many triggers and actions the release documents: one second-level heading each. */
export async function countAbilities() {
  const { files } = await loadDocs();
  let count = 0;
  for (const [path, text] of files) if (isReferencePage(path)) count += text.match(/^## \S/gm)?.length ?? 0;
  return count;
}
