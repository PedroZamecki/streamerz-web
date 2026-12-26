// What an overlay kept in an account or published on the Marketplace can hold: its settings, their limits and the
// template.json Streamerz reads. The website doesn't make these anymore; it only hands them over as .streamerz files.
import { STYLES, STYLE_FONTS } from "./overlay-styles.js";

export const ROLES = ["primary", "accent", "background", "surface", "text"];
/** The setting each color is stored in, and what it is without one. */
export const PALETTE_KEYS = { primary: "palettePrimary", accent: "paletteAccent", background: "paletteBackground", surface: "paletteSurface", text: "paletteText" };
const DEFAULT_PALETTE = { primary: "#F0503A", accent: "#93278F", background: "#FFF3D6", surface: "#FFFDF6", text: "#1B1464" };
const normalizeHex = (value) => (typeof value === "string" && /^#[\da-f]{6}$/i.test(value) ? value.toUpperCase() : null);
const ORIENTATIONS = ["landscape", "portrait"];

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
};

// Settings from before the five roles, and the role each one now is.
const LEGACY_COLORS = {
  clock: { color: "text", accent: "accent" },
  goal: { accent: "primary", secondary: "accent" },
  "now-playing": { accent: "accent" },
  "starting-soon": { accent: "primary", secondary: "accent" },
};

export const KINDS = Object.keys(KIND_RULES);

export const TITLES = {
  clock: "Stream Clock",
  goal: "Monthly Sub Goal",
  "now-playing": "Now Playing",
  "starting-soon": "Starting Soon",
};

const META = {
  clock: { icon: "lucide:clock", description: "Customizable stream clock" },
  goal: { icon: "lucide:target", description: "Customizable goal progress bar" },
  "now-playing": { icon: "lucide:music", description: "Local Spotify Now Playing card", requires: ["spotify"] },
  "starting-soon": { icon: "lucide:timer", description: "Starting Soon screen with a countdown" },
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

/** The size of the OBS browser source a design is made for. */
function sourceSize(kind, config) {
  if (kind === "starting-soon") return config.orientation === "portrait" ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 };
  const [width, height] = { clock: [460, 180], goal: [520, 140], "now-playing": [460, 120] }[kind];
  return { width, height };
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
  }[kind]();
  const colors = ROLES.map((role) => of(PALETTE_KEYS[role], role[0].toUpperCase() + role.slice(1) + " color", "color"));
  return [of("preset", "Style", "choice", { options: STYLES }), ...own, ...colors];
}

export const PAGE_FILES = ["index.html", "overlay.css", "overlay.js"];
/** The lettering of the styles, which a package carries so the page looks the same anywhere. */
export const FONT_FILES = STYLE_FONTS.map(([, file]) => file + ".woff2");

export function buildManifest(design) {
  const kind = design.template_kind;
  assertKind(kind);
  const cfg = normalizeConfig(kind, design.config);
  const name = (design.title || TITLES[kind]).trim();
  const info = META[kind];
  const { width, height } = sourceSize(kind, cfg);

  return {
    format: 1,
    name,
    meta: {
      description: info.description + " from streamerz.app.",
      variables: variablesFor(kind, cfg),
      files: [...PAGE_FILES, ...FONT_FILES].map((file) => ({ name: file })),
      template: {
        id: "streamerz.web." + design.id,
        version: "1.0.0",
        author: design.author || "",
        icon: info.icon,
        category: "overlays",
        ...(info.requires ? { requires: [...info.requires] } : {}),
        pages: [{ file: "index.html", title: name, width, height }],
      },
    },
  };
}
