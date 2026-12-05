import { siteOrigin } from "../lib/site.js";
import { localizedRoutes } from "../lib/i18n.js";
import { guideRoute } from "../lib/guides.js";
import { guidePaths, loadDocs } from "../lib/guide-source.js";
import type { APIRoute } from "astro";

// Every language is served at the same URL, so each page is listed once.
export const GET: APIRoute = async ({ site }) => {
  const origin = site ?? new URL(siteOrigin);
  const guides = guidePaths(await loadDocs()).map((path) => guideRoute(path));
  const urls = [...localizedRoutes, ...guides].map(
    (path) => `  <url><loc>${new URL(path, origin).href}</loc></url>`,
  ).join("\n");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
  return new Response(xml, {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
};
