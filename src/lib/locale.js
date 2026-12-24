// Language negotiation shared by the Worker (production) and Astro's dev middleware.
// People stay at the plain URL: a cookie set from the language menu wins, else the browser's
// Accept-Language. Translated pages are built under /pt-br/, and answer there for search engines too.

export const LANGUAGE_COOKIE = "streamerz-language";
export const LOCALES = ["en", "pt-BR"];
export const LOCALE_PREFIX = { "pt-BR": "/pt-br" };

export function cookieLocale(cookieHeader) {
  const value = new RegExp(`(?:^|;\\s*)${LANGUAGE_COOKIE}=([^;]*)`).exec(cookieHeader ?? "")?.[1];
  return LOCALES.includes(value) ? value : null;
}

export function browserLocale(acceptLanguage) {
  const ranked = String(acceptLanguage ?? "")
    .split(",")
    .map((part, index) => {
      const [tag, ...params] = part.trim().split(";");
      const q = params.map((param) => param.trim()).find((param) => param.startsWith("q="));
      const weight = q ? Number(q.slice(2)) : 1;
      return { base: tag.trim().toLowerCase().split("-")[0], weight: Number.isFinite(weight) ? weight : 0, index };
    })
    .filter(({ base, weight }) => base && weight > 0)
    .sort((a, b) => b.weight - a.weight || a.index - b.index);
  for (const { base } of ranked) {
    if (base === "pt") return "pt-BR";
    if (base === "en") return "en";
  }
  return "en";
}

export function negotiateLocale(cookieHeader, acceptLanguage) {
  return cookieLocale(cookieHeader) ?? browserLocale(acceptLanguage);
}

/** Splits a built path like /pt-br/guides/ into its locale and the public path. */
export function splitLocalePath(path) {
  for (const [locale, prefix] of Object.entries(LOCALE_PREFIX)) {
    if (path === prefix || path.startsWith(prefix + "/")) {
      return { locale, path: path.slice(prefix.length) || "/" };
    }
  }
  return { locale: "en", path };
}
