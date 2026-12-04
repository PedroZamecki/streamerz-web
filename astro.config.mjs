import { defineConfig } from "astro/config";

const apiTarget = process.env.DEV_API_ORIGIN || "http://127.0.0.1:18787";
const site = process.env.SITE_URL || "https://streamerz.streamerz-web.workers.dev";

export default defineConfig({
  site,
  output: "static",
  vite: {
    server: {
      proxy: {
        "/healthz": apiTarget,
        "/api": apiTarget,
        "/_local-supabase": apiTarget,
      },
    },
  },
});
