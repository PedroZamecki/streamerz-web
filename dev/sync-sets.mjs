// Copies the desktop's full overlay sets into public/sets, where the home page runs the real ones.
//   node dev/sync-sets.mjs [path to the streamerz repository]
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { ICONS } from "../src/lib/icons.js";
import { SETS } from "../src/lib/sets.js";

const repo = path.resolve(process.argv[2] ?? "../streamerz");
const out = path.resolve("public/sets");
const examples = path.join(repo, "assets/examples");
const PAGES = ["background", "starting", "brb", "ending", "frame", "labels", "alerts", "chat"];

const fonts = {};
await mkdir(path.join(out, "fonts"), { recursive: true });
await mkdir(path.join(out, "icons"), { recursive: true });
for (const { slug } of SETS) {
  const to = path.join(out, slug);
  await rm(to, { recursive: true, force: true });
  await mkdir(to);
  const files = path.join(examples, "theme-" + slug, "files");
  // Some sets draw their own pages; the others are built with the kit.
  const own = (await readdir(files)).includes("chat.html");
  for (const from of own ? [files] : [path.join(examples, "kit"), files]) {
    for (const file of await readdir(from)) {
      if (!["page.html", "CREDITS.txt"].includes(file)) await cp(path.join(from, file), path.join(to, file));
    }
  }
  if (own) await cp(path.join(examples, "kit/marks.css"), path.join(to, "marks.css"));
  // Streamerz draws the alert sounds itself; the website keeps a small copy of each.
  else {
    const kit = await readFile(path.join(to, "kit.js"), "utf8");
    if (!kit.includes('"sounds/" + (sounds[kind] || "follow") + ".wav"')) throw new Error("the kit's sounds moved");
    await writeFile(path.join(to, "kit.js"), kit.replace('"sounds/" + (sounds[kind] || "follow") + ".wav"', '"../sounds/" + (sounds[kind] || "follow") + ".mp3"'));
  }
  const template = JSON.parse(await readFile(path.join(examples, "theme-" + slug, "template.json"), "utf8"));
  const settings = Object.fromEntries(template.meta.variables.filter((v) => "default" in v).map((v) => [v.name, v.default]));
  await writeFile(path.join(to, "settings.json"), JSON.stringify(settings));
  fonts[slug] = ["display", "text", "hand"].map((key) => settings[key]).filter(Boolean);

  if (own) {
    // Their fonts are named in the style sheet, not in the settings.
    const style = await readFile(path.join(to, "theme.css"), "utf8");
    fonts[slug] = [...new Set([...style.matchAll(/"([A-Z][A-Za-z0-9 ]+)"/g)].map(([, name]) => name))];
    for (const file of await readdir(to)) {
      if (!file.endsWith(".html")) continue;
      const html = await readFile(path.join(to, file), "utf8");
      if (!html.includes('<link rel="stylesheet" href="theme.css">') || !html.includes('<script src="theme.js">')) throw new Error(`${slug}/${file} changed shape`);
      await writeFile(path.join(to, file), html
        .replace('<link rel="stylesheet" href="theme.css">', '<link rel="stylesheet" href="../fonts.css">\n<link rel="stylesheet" href="theme.css">')
        .replace('<script src="theme.js">', '<script src="../streamerz.js"></script>\n<script src="theme.js">'));
    }
    continue;
  }

  const page = (await readFile(path.join(examples, "kit/page.html"), "utf8"))
    .replace('<link rel="stylesheet" href="kit.css">', '<link rel="stylesheet" href="../fonts.css">\n<link rel="stylesheet" href="kit.css">')
    .replace('<script src="kit.js">', '<script src="../streamerz.js"></script>\n<script src="kit.js">');
  for (const name of PAGES) for (const tall of ["", "-vertical"]) await writeFile(path.join(to, `${name}${tall}.html`), page);
}

// The League and Minecraft overlay the home page's live streams wear.
const studio = path.join(examples, "studio/files"), live = path.join(out, "studio");
await rm(live, { recursive: true, force: true });
await mkdir(live);
for (const file of await readdir(studio)) if (!["alerts.html", "chat.html", "frame.html", "CREDITS.txt"].includes(file)) await cp(path.join(studio, file), path.join(live, file));
await writeFile(path.join(live, "index.html"), (await readFile(path.join(studio, "index.html"), "utf8"))
  .replace('<link rel="stylesheet" href="style.css">', '<link rel="stylesheet" href="../fonts.css">\n<link rel="stylesheet" href="style.css">')
  .replace('<script src="studio.js">', '<script src="../streamerz.js"></script>\n<script src="studio.js">'));
fonts.studio = ["Fraunces", "IM Fell English", "Grenze Gotisch", "Jersey 10"];

// The fonts these sets use, by the names their settings give.
const css = [];
for (const name of new Set(Object.values(fonts).flat())) {
  const file = name.toLowerCase().replaceAll(" ", "-");
  await cp(path.join(repo, `assets/overlays/fonts/${file}.woff2`), path.join(out, `fonts/${file}.woff2`));
  css.push(`@font-face{font-family:"${name}";src:url(fonts/${file}.woff2);font-weight:${["DynaPuff", "Nunito", "Gabarito", "Grenze Gotisch", "Fraunces"].includes(name) ? "400 900" : "400"}}`);
}
await writeFile(path.join(out, "fonts.css"), css.join("\n") + "\n");
await cp(path.join(repo, "assets/overlays/fonts/LICENSES.txt"), path.join(out, "fonts/LICENSES.txt"));
await cp(path.join(repo, "assets/icons/twitch.svg"), path.join(out, "icons/twitch.svg"));
for (const name of ["heart", "star", "gem", "hand-coins", "gift", "sparkles"]) {
  const shapes = ICONS[name].map(([tag, values]) => `<${tag} ${Object.entries(values).map(([key, value]) => `${key}="${value}"`).join(" ")}/>`);
  await writeFile(path.join(out, `icons/${name}.svg`),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${shapes.join("")}</svg>\n`);
}
console.log("sets:", SETS.map(({ slug }) => slug).join(", "), "| fonts:", css.length);
