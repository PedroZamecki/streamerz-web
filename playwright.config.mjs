import { defineConfig } from "@playwright/test";

const port = 18837;
const baseURL = "http://127.0.0.1:" + port;
export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.mjs",
  // Each test has a browser context of its own, so they run side by side.
  fullyParallel: true,
  use: {
    baseURL,
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
  },
  webServer: {
    command:
      "wrangler dev --local --ip 127.0.0.1 --port " +
      port +
      " --var PILOT_ENABLED:false",
    url: baseURL + "/healthz",
    reuseExistingServer: false,
    timeout: 45000,
  },
});
