import { defineConfig } from "@playwright/test";

const astroPort = 18841;
const apiPort = 18842;
const baseURL = `http://127.0.0.1:${astroPort}`;

export default defineConfig({
  testDir: "./tests",
  testMatch: "e2e-supabase.spec.mjs",
  timeout: 45_000,
  use: {
    baseURL,
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
  },
  webServer: {
    command: `PILOT_OPEN_SIGNUPS=false DESKTOP_ENABLED=true PORT=${astroPort} DEV_API_PORT=${apiPort} node dev/dev.mjs`,
    url: `${baseURL}/healthz`,
    reuseExistingServer: false,
    timeout: 45_000,
  },
});
