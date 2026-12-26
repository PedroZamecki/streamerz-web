// Overlay Studio .streamerz ZIP packager, plus re-exports of the lightweight design model.
import { zipSync, strToU8 } from "fflate";
import { ICONS } from "./icons.js";
import { OVERLAY_CSS, bootOverlay, fontFaces } from "./overlay-export.js";
import { renderOverlay } from "./overlay-runtime.js";
import { PALETTE_KEYS, ROLES } from "./palette.js";
import { FONT_FILES, PAGE_FILES, TITLES, buildManifest, normalizeConfig } from "./studio-templates.js";

export {
  CLOUD_KINDS,
  FONT_FILES,
  KINDS,
  ORIENTATIONS,
  TEMPLATE_DEFAULTS,
  UUID_RE,
  buildManifest,
  createDraft,
  normalizeConfig,
  paletteOf,
  permissionsFor,
  readStudioDraft,
  sourceSize,
  stageSize,
  withPalette,
  writeStudioDraft,
} from "./studio-templates.js";

// The icons a page draws, taken from the one Lucide registry.
const PAGE_ICONS = {
  "now-playing": ["music"],
  "alert-card": ["bell", "gift", "user-plus", "hand-coins"],
};

function pageFiles(kind, cfg) {
  const icons = Object.fromEntries((PAGE_ICONS[kind] ?? []).map((name) => [name, ICONS[name]]));
  const colors = ROLES.map((role) => `--ov-${role}:${cfg[PALETTE_KEYS[role]]};`).join("");
  return {
    // Fixed text only: what the user typed travels as settings, never as markup or script.
    "index.html": `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${TITLES[kind]}</title>
<link rel="stylesheet" href="overlay.css">
</head>
<body>
<main id="root"></main>
<script src="overlay.js"></script>
</body>
</html>
`,
    "overlay.css": `${fontFaces("")}
:root{${colors}}
html,body{margin:0;width:100%;height:100%;background:transparent;overflow:hidden}
#root{width:100vw;height:100vh}
${OVERLAY_CSS}`,
    "overlay.js": `"use strict";
(${bootOverlay.toString()})(${JSON.stringify(kind)}, ${JSON.stringify(icons)}, ${renderOverlay.toString()});
`,
  };
}

/** `fonts` holds the bytes of each of FONT_FILES by name. */
export function packageOverlay(design, fonts) {
  const manifest = buildManifest(design);
  const kind = design.template_kind;
  const actions = {
    data: {
      actions: Array.isArray(design.actions) ? design.actions : [],
      commands: Array.isArray(design.commands) ? design.commands : [],
      timers: Array.isArray(design.timers) ? design.timers : [],
    },
  };
  const files = pageFiles(kind, normalizeConfig(kind, design.config));
  return zipSync(
    {
      "template.json": strToU8(JSON.stringify(manifest, null, 2)),
      "actions.json": strToU8(JSON.stringify(actions, null, 2)),
      ...Object.fromEntries(PAGE_FILES.map((name) => ["files/" + name, strToU8(files[name])])),
      ...Object.fromEntries(FONT_FILES.map((name) => ["files/" + name, fonts[name]])),
    },
    { level: 0 },
  );
}
