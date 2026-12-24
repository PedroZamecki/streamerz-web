import { siteOrigin } from "../lib/site.js";
import { localizedRoutes } from "../lib/i18n.js";
import { LOCALE_PREFIX } from "../lib/locale.js";
import { guideRoute } from "../lib/guides.js";
import { guidePaths, loadDocs, readDoc } from "../lib/guide-source.js";
import type { APIRoute } from "astro";

// A page that exists in Portuguese is listed at both of its addresses, each naming the other.
export const GET: APIRoute = async ({ site }) => {
  const origin = site ?? new URL(siteOrigin);
  const source = await loadDocs();
  const pages = new Map<string, boolean>();
  for (const path of localizedRoutes) if (path !== "/account/" && path !== "/pilot/") pages.set(path, true);
  for (const path of guidePaths(source)) pages.set(guideRoute(path)!, readDoc(source, path, "pt-BR")?.lang === "pt-BR");

  const urls = [...pages].flatMap(([path, translated]) => {
    const english = new URL(path, origin).href;
    if (!translated) return [`  <url><loc>${english}</loc></url>`];
    const portuguese = new URL(LOCALE_PREFIX["pt-BR"] + path, origin).href;
    const links = [["en", english], ["pt-BR", portuguese], ["x-default", english]]
      .map(([lang, href]) => `<xhtml:link rel="alternate" hreflang="${lang}" href="${href}"/>`).join("");
    return [english, portuguese].map((loc) => `  <url><loc>${loc}</loc>${links}</url>`);
  }).join("\n");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls}\n</urlset>\n`;
  return new Response(xml, {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
};
