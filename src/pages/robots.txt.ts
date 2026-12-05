import { siteOrigin } from "../lib/site.js";
import type { APIRoute } from "astro";

export const GET: APIRoute = ({ site }) => {
  const origin = site ?? new URL(siteOrigin);
  const sitemapUrl = new URL("/sitemap.xml", origin).href;
  const body = `User-agent: *\nAllow: /\nDisallow: /pilot/\nDisallow: /api/\n\nSitemap: ${sitemapUrl}\n`;
  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};
