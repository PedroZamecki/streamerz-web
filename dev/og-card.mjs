// Photographs the home page's particles as the picture links show, public/images/og-card.png.
//   CHROMIUM_PATH=/usr/bin/chromium node dev/og-card.mjs http://127.0.0.1:4399/
import { chromium } from "@playwright/test";

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: "dark", locale: "en-US" });
await page.goto(process.argv[2]);
await page.addStyleTag({ content: `.header-actions, .primary-nav, .dock { visibility: hidden }
  .site-header { position: absolute; inset: 1.5rem 0 auto } .brand { font-size: 1.5rem } .brand img { inline-size: 40px; block-size: 40px } .act h1 { font-size: 172px !important }` });
await page.waitForTimeout(500);
await page.setViewportSize({ width: 1200, height: 631 });
await page.waitForTimeout(5000);
await page.screenshot({ path: "public/images/og-card.png", clip: { x: 0, y: 0, width: 1200, height: 630 } });
await browser.close();
