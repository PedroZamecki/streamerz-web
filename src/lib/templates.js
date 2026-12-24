// Overlay Studio designs: defaults, validation, drafts and .streamerz ZIP packaging.
import { zipSync, strToU8 } from "fflate";
import { ICONS } from "./icons.js";
import { OVERLAY_CSS, bootOverlay, renderOverlay } from "./overlay-runtime.js";
import { STYLES, STYLE_FONTS, fontFaces } from "./overlay-styles.js";
import { DEFAULT_PALETTE, PALETTE_KEYS, ROLES, normalizeHex } from "./palette.js";

const STUDIO_DRAFT_KEY = "streamerz.studio.v3";
const LEGACY_DRAFT_KEY = "streamerz.studio.v2";
export const UUID_RE = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
export const ORIENTATIONS = ["landscape", "portrait"];

// One rule per setting: how a stored or typed value is checked before it is used.
const text = (value, max) => ({ type: "text", value, max });
const int = (value, min, max, step = 1) => ({ type: "int", value, min, max, step });
const bool = (value) => ({ type: "bool", value });
const choice = (value, options) => ({ type: "choice", value, options });

const style = choice(STYLES[0], STYLES);
// Styles from before these six, and the nearest one now.
const OLD_STYLES = { glass: "poster", broadcast: "poster", neon: "arcade", minimal: "film" };

const KIND_RULES = {
  clock: {
    preset: style,
    label: text("Local time", 60),
    size: int(64, 28, 128, 2),
    seconds: bool(false),
    hours12: bool(false),
  },
  goal: {
    preset: style,
    label: text("Monthly Sub Goal", 60),
    current: int(68, 0, 1_000_000),
    target: int(100, 1, 1_000_000),
    unit: text("subs", 24),
    showPercent: bool(true),
  },
  "now-playing": {
    preset: style,
    showProgress: bool(true),
    sampleTrack: text("Midnight Signal", 60),
    sampleArtist: text("Kairo Wave", 60),
  },
  "starting-soon": {
    preset: style,
    headline: text("Stream starts shortly", 60),
    subtext: text("Checking audio & scenes", 100),
    minutes: int(5, 1, 120),
  },
  "alert-card": {
    preset: style,
    showSubs: bool(true),
    showFollows: bool(true),
    showTips: bool(true),
    duration: int(5, 2, 15),
    showAmount: bool(true),
  },
  "multi-chat": {
    preset: style,
    lines: int(6, 2, 12),
    showPlatform: bool(true),
    showTime: bool(false),
  },
  "camera-frame": {
    preset: style,
    frameRatio: choice("auto", ["auto", "16:9", "9:16"]),
    stroke: int(6, 2, 24),
    radius: int(0, 0, 96),
    label: text("", 40),
  },
};

// Settings from before the five roles, and the role each one now is.
const LEGACY_COLORS = {
  clock: { color: "text", accent: "accent" },
  goal: { accent: "primary", secondary: "accent" },
  "now-playing": { accent: "accent" },
  "starting-soon": { accent: "primary", secondary: "accent" },
};

export const KINDS = Object.keys(KIND_RULES);

/** The kinds the account service can store and publish; the others are exported only. */
export const CLOUD_KINDS = ["clock", "goal", "now-playing", "starting-soon"];

const TITLES = {
  clock: "Stream Clock",
  goal: "Monthly Sub Goal",
  "now-playing": "Now Playing",
  "starting-soon": "Starting Soon",
  "alert-card": "Alert Card",
  "multi-chat": "Multi-Chat Box",
  "camera-frame": "Camera Frame",
};

const META = {
  clock: { icon: "lucide:clock", description: "Customizable stream clock" },
  goal: { icon: "lucide:target", description: "Customizable goal progress bar" },
  "now-playing": { icon: "lucide:music", description: "Local Spotify Now Playing card", requires: ["spotify"] },
  "starting-soon": { icon: "lucide:timer", description: "Starting Soon screen with a countdown" },
  "alert-card": { icon: "lucide:bell", description: "Follow, sub and tip alert card", permissions: ["alerts.read"] },
  "multi-chat": { icon: "lucide:message-square", description: "Chat of every connected platform", permissions: ["chat.read"] },
  "camera-frame": { icon: "lucide:frame", description: "Frame for a camera or vertical video" },
};

function assertKind(kind) {
  if (!Object.hasOwn(KIND_RULES, kind)) throw new Error("Unknown overlay kind: " + String(kind).slice(0, 40));
}

export function normalizeConfig(kind, raw = {}) {
  assertKind(kind);
  const source = raw && typeof raw === "object" ? raw : {};
  const out = {};
  for (const [key, rule] of Object.entries(KIND_RULES[kind])) {
    let value = Object.hasOwn(source, key) ? source[key] : undefined;
    if (rule === style && Object.hasOwn(OLD_STYLES, value)) value = OLD_STYLES[value];
    out[key] = rule.value;
    if (rule.type === "bool" && typeof value === "boolean") out[key] = value;
    else if (rule.type === "choice" && rule.options.includes(value)) out[key] = value;
    else if (rule.type === "text" && typeof value === "string") out[key] = value.slice(0, rule.max);
    else if (rule.type === "int" && value !== "" && value !== null && Number.isFinite(Number(value))) {
      const stepped = rule.min + Math.round((Number(value) - rule.min) / rule.step) * rule.step;
      out[key] = Math.min(rule.max, Math.max(rule.min, stepped));
    }
  }
  if (kind === "alert-card" && !out.showSubs && !out.showFollows && !out.showTips) {
    out.showSubs = out.showFollows = out.showTips = true;
  }

  const legacy = LEGACY_COLORS[kind] ?? {};
  for (const role of ROLES) {
    const alias = Object.keys(legacy).find((key) => legacy[key] === role);
    out[PALETTE_KEYS[role]] =
      normalizeHex(source[PALETTE_KEYS[role]]) ?? normalizeHex(alias && source[alias]) ?? DEFAULT_PALETTE[role];
  }
  // Older readers (saved designs, listings) still find their names, always derived from the roles.
  for (const [alias, role] of Object.entries(legacy)) out[alias] = out[PALETTE_KEYS[role]];
  out.orientation = ORIENTATIONS.includes(source.orientation) ? source.orientation : "landscape";
  return out;
}

export const TEMPLATE_DEFAULTS = Object.fromEntries(
  KINDS.map((kind) => [kind, { template_kind: kind, title: TITLES[kind], config: normalizeConfig(kind) }]),
);

export function paletteOf(config) {
  return Object.fromEntries(ROLES.map((role) => [role, config[PALETTE_KEYS[role]]]));
}

export function withPalette(kind, config, colors) {
  const next = { ...config };
  for (const role of ROLES) next[PALETTE_KEYS[role]] = colors[role];
  return normalizeConfig(kind, next);
}

export function createDraft(kind = "clock") {
  assertKind(kind);
  const base = TEMPLATE_DEFAULTS[kind];
  return {
    id: crypto.randomUUID(),
    template_kind: kind,
    title: base.title,
    config: structuredClone(base.config),
  };
}

export function stageSize(orientation) {
  return orientation === "portrait" ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 };
}

/** The size of the OBS browser source a design is made for. */
export function sourceSize(kind, config = {}) {
  assertKind(kind);
  if (kind === "starting-soon") return stageSize(config.orientation);
  if (kind === "camera-frame") {
    const ratio =
      config.frameRatio === "16:9" || config.frameRatio === "9:16"
        ? config.frameRatio
        : config.orientation === "portrait" ? "9:16" : "16:9";
    return ratio === "9:16" ? { width: 360, height: 640 } : { width: 640, height: 360 };
  }
  const sizes = {
    clock: [460, 180],
    goal: [520, 140],
    "now-playing": [460, 120],
    "alert-card": [640, 180],
    "multi-chat": [480, 720],
  };
  const [width, height] = sizes[kind];
  return { width, height };
}

export function permissionsFor(kind) {
  return [...(META[kind]?.permissions ?? [])];
}

function draftState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STUDIO_DRAFT_KEY));
    if (saved?.drafts && Object.hasOwn(KIND_RULES, saved.active)) return saved;
  } catch {}

  try {
    const legacy = JSON.parse(localStorage.getItem(LEGACY_DRAFT_KEY));
    const kind = legacy?.template_kind;
    if (Object.hasOwn(KIND_RULES, kind)) {
      return { active: kind, drafts: { [kind]: legacy } };
    }
  } catch {}

  return { active: "clock", drafts: {} };
}

export function readStudioDraft(kind) {
  try {
    const { active, drafts } = draftState();
    const raw = drafts[kind ?? active];
    if (
      raw &&
      UUID_RE.test(raw.id) &&
      Object.hasOwn(KIND_RULES, raw.template_kind) &&
      typeof raw.title === "string" &&
      raw.title.trim().length > 0 &&
      raw.title.length <= 60
    ) {
      return {
        id: raw.id,
        template_kind: raw.template_kind,
        title: raw.title,
        config: normalizeConfig(raw.template_kind, raw.config ?? {}),
      };
    }
  } catch {}
  return null;
}

export function writeStudioDraft(draft) {
  try {
    const { drafts } = draftState();
    drafts[draft.template_kind] = draft;
    localStorage.setItem(STUDIO_DRAFT_KEY, JSON.stringify({ active: draft.template_kind, drafts }));
    return true;
  } catch {
    return false;
  }
}

function variablesFor(kind, cfg) {
  const rule = KIND_RULES[kind];
  const of = (name, label, type, extra = {}) => ({ name, label, kind: type, default: cfg[name], ...extra });
  const slider = (name, label) => of(name, label, "slider", { min: rule[name].min, max: rule[name].max, step: rule[name].step });
  const own = {
    clock: () => [
      { name: "format", label: "Format", kind: "choice", default: cfg.hours12 ? "12 hours" : "24 hours", options: ["24 hours", "12 hours"] },
      of("seconds", "Show seconds", "boolean"),
      of("label", "Label", "text"),
      slider("size", "Size"),
    ],
    goal: () => [
      of("label", "Goal label", "text"),
      of("current", "Current", "integer"),
      of("target", "Target", "integer"),
      of("unit", "Unit", "text"),
      of("showPercent", "Show percent", "boolean"),
    ],
    "now-playing": () => [
      of("showProgress", "Show progress bar", "boolean"),
      of("sampleTrack", "Fallback title", "text"),
      of("sampleArtist", "Fallback artist", "text"),
    ],
    "starting-soon": () => [
      of("headline", "Headline", "text"),
      of("subtext", "Subtext", "text"),
      of("minutes", "Countdown minutes", "integer"),
    ],
    "alert-card": () => [
      of("showSubs", "Show subscriptions", "boolean"),
      of("showFollows", "Show follows", "boolean"),
      of("showTips", "Show tips", "boolean"),
      slider("duration", "Seconds on screen"),
      of("showAmount", "Show tip amount", "boolean"),
    ],
    "multi-chat": () => [
      slider("lines", "Messages on screen"),
      of("showPlatform", "Show platform name", "boolean"),
      of("showTime", "Show time", "boolean"),
    ],
    "camera-frame": () => [
      slider("stroke", "Border width"),
      slider("radius", "Rounded corners"),
      of("label", "Name", "text"),
    ],
  }[kind]();
  const colors = ROLES.map((role) => of(PALETTE_KEYS[role], role[0].toUpperCase() + role.slice(1) + " color", "color"));
  return [of("preset", "Style", "choice", { options: STYLES }), ...own, ...colors];
}

const PAGE_FILES = ["index.html", "overlay.css", "overlay.js"];
/** The lettering of the styles, which a package carries so the page looks the same anywhere. */
export const FONT_FILES = STYLE_FONTS.map(([, file]) => file + ".woff2");

export function buildManifest(design) {
  const kind = design.template_kind;
  assertKind(kind);
  const cfg = normalizeConfig(kind, design.config);
  const name = (design.title || TITLES[kind]).trim();
  const info = META[kind];
  const icon = typeof design.icon === "string" && design.icon.trim() ? design.icon.trim() : info.icon;
  const category =
    typeof design.category === "string" && design.category.trim() ? design.category.trim() : "overlays";
  const hasActions = [design.actions, design.commands, design.timers].some((list) => Array.isArray(list) && list.length);
  const hideActions = typeof design.hideActions === "boolean" ? design.hideActions : hasActions;
  const { width, height } = sourceSize(kind, cfg);

  return {
    format: 1,
    name,
    meta: {
      description: info.description + " exported from Streamerz Overlay Studio.",
      variables: variablesFor(kind, cfg),
      files: [...PAGE_FILES, ...FONT_FILES].map((file) => ({ name: file })),
      ...(info.permissions ? { permissions: [...info.permissions] } : {}),
      template: {
        id: "streamerz.web." + design.id,
        version: "1.0.0",
        author: design.author || "",
        icon,
        category,
        ...(hideActions ? { hideActions: true } : {}),
        ...(info.requires ? { requires: [...info.requires] } : {}),
        pages: [{ file: "index.html", title: name, width, height }],
      },
    },
  };
}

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
