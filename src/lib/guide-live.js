// Keeps a guide on the latest Streamerz release: when GitHub has a newer release than the one this
// page was built from, its Markdown (translated when available) is fetched and rendered in place.
import { blobUrl, isNewerRelease, rawUrl, translationPath } from "./guides.js";
import { translator } from "./i18n.js";

const article = document.querySelector("[data-guide]");
if (article) refresh(article).catch(() => {});

async function fetchText(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(8000) }).catch(() => null);
  return response?.ok ? response.text() : null;
}

async function refresh(article) {
  const { guidePath: path, guideTag: builtTag, guideLang: lang, guideBundled } = article.dataset;
  // Translations kept in this site only change when it is deployed.
  if (guideBundled !== undefined) return;
  const release = await fetch("/api/releases/latest").then((response) => response.ok ? response.json() : null);
  const tag = release?.tag;
  if (!tag || !isNewerRelease(tag, builtTag)) return;

  // Fetch the same file the page was built from: its translation, else the English original.
  // Translations added upstream since then appear with the next deploy.
  const locale = document.documentElement.lang;
  const file = lang === "en" ? path : translationPath(path, lang);
  const markdown = await fetchText(rawUrl(tag, file));
  if (markdown === null) return;

  const { renderDoc } = await import("./markdown.js");
  const { html } = renderDoc(markdown, { path, tag });
  const body = article.querySelector("[data-guide-body]");
  body.replaceChildren(...new DOMParser().parseFromString(html, "text/html").body.childNodes);

  const t = translator(locale);
  article.querySelector("[data-guide-version]").textContent = t("From Streamerz {version}", { version: tag });
  article.querySelector("[data-guide-github]")?.setAttribute("href", blobUrl(tag, file));
  article.querySelector("[data-guide-raw]")?.setAttribute("href", rawUrl(tag, file));
  article.dataset.guideTag = tag;
  if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
}
