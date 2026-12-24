// Renders Streamerz repository Markdown for the guides, at build time and in the browser.
// Raw HTML is shown as text, links keep to http(s)/mailto, and links between docs stay on the site.
import { Marked, Renderer } from "marked";
import { DOCS_REPO, guideRoute } from "./guides.js";

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

export function headingId(text) {
  return text
    .toLowerCase()
    .trim()
    .replace(/<[^>]*>/g, "")
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

function resolve(href, fromPath) {
  const base = new URL(fromPath, "https://repo.invalid/");
  const target = new URL(href, base);
  return target.origin === base.origin ? { path: decodeURIComponent(target.pathname.slice(1)), hash: target.hash } : null;
}

/** Where a link inside `fromPath` (a repository path) should point on the site. */
export function docHref(href, fromPath, tag) {
  if (href.startsWith("#")) return href;
  if (/^(https?:|mailto:)/i.test(href)) return href;
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("//")) return null;
  const target = resolve(href, fromPath);
  if (!target) return null;
  const route = guideRoute(target.path);
  if (route) return route + target.hash;
  const kind = target.path.endsWith("/") || !/\.[^/]+$/.test(target.path) ? "tree" : "blob";
  return `https://github.com/${DOCS_REPO}/${kind}/${tag}/${target.path}${target.hash}`;
}

/** At most 160 letters, ending with a whole sentence or at least a whole word. */
export function shorten(text) {
  if (text.length <= 160) return text;
  const sentence = /^.{40,159}[.!?](?=\s)/.exec(text)?.[0];
  return sentence ?? text.slice(0, 157).replace(/[\s,;:(]+\S*$/, "") + "...";
}

/** Renders one repository Markdown file. Returns { html, title, description, sections } (the second-level headings). */
export function renderDoc(markdown, { path, tag }) {
  const ids = new Map();
  let title = "";
  let description = "";
  const sections = [];

  const marked = new Marked({
    gfm: true,
    walkTokens(token) {
      if (!title && token.type === "heading" && token.depth === 1) title = token.text;
      if (token.type === "heading" && token.depth === 2) sections.push(token.text);
      if (!description && token.type === "paragraph") {
        description = token.text.replace(/[`*_]|\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\s+/g, " ").trim();
      }
    },
    renderer: {
      html({ text }) {
        return escapeHtml(text);
      },
      heading({ tokens, depth, text }) {
        const base = headingId(text) || "section";
        const seen = ids.get(base) ?? 0;
        ids.set(base, seen + 1);
        const id = seen ? `${base}-${seen}` : base;
        return `<h${depth} id="${escapeHtml(id)}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
      },
      link({ href, title: linkTitle, tokens }) {
        const text = this.parser.parseInline(tokens);
        const target = docHref(href, path, tag);
        if (!target) return text;
        const external = /^https?:/i.test(target);
        return `<a href="${escapeHtml(target)}"${linkTitle ? ` title="${escapeHtml(linkTitle)}"` : ""}${external ? ' rel="noopener"' : ""}>${text}</a>`;
      },
      image({ href, text }) {
        const target = resolve(href, path);
        const src = /^https:/i.test(href) ? href
          : target ? `https://raw.githubusercontent.com/${DOCS_REPO}/${tag}/${target.path}` : null;
        return src ? `<img src="${escapeHtml(src)}" alt="${escapeHtml(text)}" loading="lazy">` : escapeHtml(text);
      },
      table(token) {
        // Wide reference tables scroll inside the article instead of widening the page.
        return `<div class="table-scroll">${Renderer.prototype.table.call(this, token)}</div>\n`;
      },
    },
  });

  const html = marked.parse(markdown);
  return { html, title, description: shorten(description), sections };
}
