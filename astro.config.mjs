import { defineConfig } from "astro/config";
import { siteOrigin } from "./src/lib/site.js";

const apiTarget = process.env.DEV_API_ORIGIN || "http://127.0.0.1:18787";

export default defineConfig({
  site: siteOrigin,
  output: "static",
  vite: {
    server: {
      proxy: {
        "/healthz": apiTarget,
        "/api": apiTarget,
      },
    },
  },
});
