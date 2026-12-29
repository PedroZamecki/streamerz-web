import { defineConfig } from "astro/config";
import { siteOrigin } from "./src/lib/site.js";
import { localizedRoutes } from "./src/lib/i18n.js";
import { LOCALE_PREFIX } from "./src/lib/locale.js";
import { languageDevPlugin } from "./dev/language-plugin.mjs";
import { publicPagesPlugin } from "./dev/pages-plugin.mjs";

const apiTarget = process.env.DEV_API_ORIGIN || "http://127.0.0.1:18787";

// The same pages again under /pt-br/, each as a route of its own so it links only its own styles.
const portuguesePages = {
  name: "portuguese-pages",
  hooks: {
    "astro:config:setup": ({ config, injectRoute }) => {
      const add = (pattern, file) => injectRoute({
        pattern: LOCALE_PREFIX["pt-BR"] + pattern,
        entrypoint: new URL(`pages/${file}.astro`, config.srcDir),
      });
      for (const route of localizedRoutes) {
        const page = route.slice(1, -1);
        add(route, ["", "guides"].includes(page) ? `${page}/index`.replace(/^\//, "") : page);
      }
      add("/guides/[...doc]", "guides/[...doc]");
    },
  },
};

export default defineConfig({
  site: siteOrigin,
  output: "static",
  integrations: [portuguesePages],
  // Everything linked, nothing inlined: pages hold under script-src 'self' and need no inline styles.
  build: { inlineStylesheets: "never" },
  vite: {
    plugins: [publicPagesPlugin(), languageDevPlugin()],
    build: { assetsInlineLimit: 0 },
    server: {
      proxy: {
        "/healthz": apiTarget,
        "/api": apiTarget,
      },
    },
  },
});
