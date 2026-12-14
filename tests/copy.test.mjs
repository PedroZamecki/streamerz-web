import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import { ICONS } from "../src/lib/icons.js";

const CHECK_EXTS = new Set([".astro", ".js", ".mjs", ".css", ".md", ".html", ".sql"]);
const ROOTS = ["src", "service", "dev", "vps-relay", "AGENTS.md", "README.md", "PLAN.md"];

async function walk(target, list = []) {
  const full = join(process.cwd(), target);
  try {
    const entries = await readdir(full, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.name === "node_modules" || entry.name === "dist") continue;
      const next = join(target, entry.name);
      if (entry.isDirectory()) await walk(next, list);
      else if (CHECK_EXTS.has(extname(entry.name))) list.push(next);
    }
  } catch {
    list.push(target);
  }
  return list;
}

test("copy and docs contain zero em dashes or en dashes", async () => {
  const files = [];
  for (const root of ROOTS) await walk(root, files);
  const violations = [];
  for (const file of files) {
    const content = await readFile(join(process.cwd(), file), "utf8");
    if (/[—–]/.test(content)) violations.push(file);
  }
  assert.deepEqual(violations, [], "Found em/en dash in: " + violations.join(", "));
});

test("every <Icon /> and iconEl() reference exists in the Lucide registry", async () => {
  const files = [];
  await walk("src", files);
  const missing = [];
  for (const file of files) {
    if (![".astro", ".js", ".mjs"].includes(extname(file))) continue;
    const content = await readFile(join(process.cwd(), file), "utf8");
    for (const m of content.matchAll(/<Icon\s+name="([^"]+)"/g)) {
      if (!Object.hasOwn(ICONS, m[1])) missing.push(`${file}: ${m[1]}`);
    }
    for (const m of content.matchAll(/iconEl\(\s*"([^"]+)"/g)) {
      if (!Object.hasOwn(ICONS, m[1])) missing.push(`${file}: ${m[1]}`);
    }
  }
  assert.deepEqual(missing, [], "Unknown Lucide icon keys: " + missing.join(", "));
});
