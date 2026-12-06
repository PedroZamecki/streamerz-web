// `npm run dev` twin of the Worker's servePage(): plain URLs, language from cookie or browser.
// Astro hides request headers from prerendered pages in dev, so this negotiates in Vite's
// middleware and rewrites the request to the built /pt-br/ route.
import { LANGUAGE_COOKIE, LOCALE_PREFIX, negotiateLocale, splitLocalePath } from "../src/lib/locale.js";
import { localizedRoutes } from "../src/lib/i18n.js";

// Routes with a translated build; the rest (like /dev/) stay English, as the Worker's fallback does.
const translated = (path) => localizedRoutes.includes(path) || path.startsWith("/guides/");

export function languageDevPlugin() {
  return {
    name: "streamerz-language",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.method !== "GET" && req.method !== "HEAD") return next();
        const url = new URL(req.url, "http://dev.invalid");
        if (/^\/(?:api|healthz|_|@|node_modules|src)\b|\.[a-z0-9]+$/i.test(url.pathname)) return next();
        if (req.headers["sec-fetch-dest"] && req.headers["sec-fetch-dest"] !== "document") return next();

        const built = splitLocalePath(url.pathname);
        if (built.locale !== "en") {
          res.writeHead(302, {
            Location: built.path + url.search,
            "Set-Cookie": `${LANGUAGE_COOKIE}=${built.locale}; Path=/; Max-Age=31536000; SameSite=Lax`,
          });
          return res.end();
        }
        const locale = negotiateLocale(req.headers.cookie, req.headers["accept-language"]);
        if (locale !== "en" && translated(url.pathname)) req.url = LOCALE_PREFIX[locale] + url.pathname + url.search;
        next();
      });
    },
  };
}
