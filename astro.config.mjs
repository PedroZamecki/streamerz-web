import { defineConfig } from "astro/config";
import { siteOrigin } from "./src/lib/site.js";
import { languageDevPlugin } from "./dev/language-plugin.mjs";

const apiTarget = process.env.DEV_API_ORIGIN || "http://127.0.0.1:18787";

export default defineConfig({
  site: siteOrigin,
  output: "static",
  // Everything linked, nothing inlined: pages hold under script-src 'self' and need no inline styles.
  build: { inlineStylesheets: "never" },
  vite: {
    plugins: [languageDevPlugin()],
    build: { assetsInlineLimit: 0 },
    server: {
      proxy: {
        "/healthz": apiTarget,
        "/api": apiTarget,
      },
    },
  },
});
