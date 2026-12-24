// What the search box looks through: pages, guides, overlays and every trigger and action of the release.
// One small file per language, fetched the first time somebody searches.
import type { APIRoute } from "astro";
import { BUILTIN_OVERLAYS } from "../../lib/catalog.js";
import { GUIDE_DOCS, guideRoute, isReferencePage } from "../../lib/guides.js";
import { loadDocs, readDoc } from "../../lib/guide-source.js";
import { translator } from "../../lib/i18n.js";
import { headingId, renderDoc } from "../../lib/markdown.js";

export const getStaticPaths = () => ["en", "pt-BR"].map((locale) => ({ params: { locale } }));

export const GET: APIRoute = async ({ params }) => {
  const locale = params.locale!;
  const t = translator(locale);
  const source = await loadDocs();
  const found: [name: string, kind: string, href: string, group?: string][] = [
    [t("Install"), "page", "/guides/install/"],
    [t("Overlay Studio"), "page", "/studio/"],
    [t("Marketplace"), "page", "/marketplace/"],
    [t("Guides"), "page", "/guides/"],
    [t("Account"), "page", "/account/"],
    [t("OBS Overlays"), "guide", "/guides/overlays/"],
  ];
  for (const doc of GUIDE_DOCS) if (source.files.has(doc.path)) found.push([t(doc.title), "guide", guideRoute(doc.path)!]);
  for (const item of BUILTIN_OVERLAYS) found.push([t(item.name), "overlay", `/marketplace/#${item.slug}`]);
  for (const path of [...source.files.keys()].filter(isReferencePage).sort()) {
    const { title, sections } = renderDoc(readDoc(source, path, locale)!.markdown, { path, tag: source.tag });
    const group = title.replace(/\s*\([^)]*\)\s*$/, "");
    for (const name of sections) found.push([name, path.includes("/triggers/") ? "trigger" : "action", `${guideRoute(path)}#${headingId(name)}`, group]);
  }
  return new Response(JSON.stringify(found), { headers: { "Content-Type": "application/json" } });
};
