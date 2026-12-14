// Five-role palettes for the Overlay Studio: presets, WCAG 2.2 contrast and local image extraction.
// Pure functions: no DOM, so they run the same in the browser and in Node tests.

export const ROLES = ["primary", "accent", "background", "surface", "text"];

/** The flat config field each role is stored in. */
export const PALETTE_KEYS = {
  primary: "palettePrimary",
  accent: "paletteAccent",
  background: "paletteBackground",
  surface: "paletteSurface",
  text: "paletteText",
};

const preset = (id, name, primary, accent, background, surface, text) => ({
  id,
  name,
  colors: { primary, accent, background, surface, text },
});

export const PRESETS = [
  preset("cyber-neon", "Cyber Neon", "#22D3EE", "#D98CFF", "#090E1D", "#16213B", "#F8FAFC"),
  preset("cozy-night", "Cozy Night", "#FFB570", "#E69ABD", "#201926", "#352A3A", "#FFF6EA"),
  preset("liquid-glass", "Liquid Glass", "#A78BFA", "#22D3EE", "#101012", "#27272A", "#FAFAFA"),
  preset("broadcast-clean", "Broadcast Clean", "#1748BE", "#006653", "#F5F8FF", "#FFFFFF", "#142338"),
  preset("rose-gold", "Rose Gold", "#F5AD9B", "#EAC68A", "#23151A", "#3C262E", "#FFF6F3"),
  preset("emerald", "Emerald", "#34D399", "#A3E635", "#061E1B", "#10352F", "#F0FDF4"),
];

export const DEFAULT_PALETTE = PRESETS[2].colors;

export function normalizeHex(value) {
  return typeof value === "string" && /^#[\da-f]{6}$/i.test(value) ? value.toUpperCase() : null;
}

export function parseHex(hex) {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function toHex([r, g, b]) {
  return "#" + [r, g, b].map((c) => Math.round(c).toString(16).padStart(2, "0")).join("").toUpperCase();
}

export function luminance(rgb) {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG ratio between two [r, g, b] colors. */
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

export function composite(top, alpha, under) {
  return top.map((c, i) => c * alpha + under[i] * (1 - alpha));
}

export function rgbToHsl([r, g, b]) {
  const [x, y, z] = [r / 255, g / 255, b / 255];
  const max = Math.max(x, y, z);
  const min = Math.min(x, y, z);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return [0, 0, l * 100];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === x ? ((y - z) / d) % 6 : max === y ? (z - x) / d + 2 : (x - y) / d + 4;
  return [(h * 60 + 360) % 360, Math.min(1, s) * 100, l * 100];
}

export function hslToRgb([h, s, l]) {
  const sat = s / 100;
  const light = l / 100;
  const a = sat * Math.min(light, 1 - light);
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return 255 * (light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return [f(0), f(8), f(4)].map(Math.round);
}

const hueDistance = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
const minRatio = (color, bases) => Math.min(...bases.map((base) => contrast(color, base)));

/** Moves lightness one point at a time toward the text color until every base passes, else uses text. */
function liftToward(rgb, text, bases, needed) {
  const [h, s, start] = rgbToHsl(rgb);
  const step = luminance(text) > 0.4 ? 1 : -1;
  if (minRatio(rgb, bases) >= needed) return rgb;
  for (let l = start + step; l >= 0 && l <= 100; l += step) {
    const next = hslToRgb([h, s, l]);
    if (minRatio(next, bases) >= needed) return next;
  }
  return text;
}

// What each design really draws its words on. "glass" is translucent, so it is measured over both
// white and black video; "scene" has nothing behind the words, so no ratio can be promised.
export function backingFor(kind, config = {}) {
  if (kind === "clock") {
    if (config.preset === "minimal") return { type: "scene" };
    if (config.preset === "neon" || config.preset === "broadcast") return { type: "solid", role: "background" };
    return { type: "glass", role: "surface" };
  }
  if (kind === "goal") {
    if (config.preset === "minimal") return { type: "scene" };
    if (config.preset === "broadcast") return { type: "solid", role: "background" };
    return { type: "glass", role: "surface" };
  }
  if (kind === "now-playing") return { type: "glass", role: "surface" };
  if (kind === "starting-soon") return { type: "solid", role: "background", glow: true };
  if (kind === "camera-frame" && !config.label) return { type: "scene" };
  return { type: "solid", role: "surface" };
}

export const GLASS_OPACITY = 0.92;
export const GLOW_OPACITY = 0.22;

function basesFor(colors, backing) {
  const base = parseHex(colors[backing.role]);
  if (backing.type === "glass") {
    return [
      { role: backing.role, over: "white", rgb: composite(base, GLASS_OPACITY, [255, 255, 255]) },
      { role: backing.role, over: "black", rgb: composite(base, GLASS_OPACITY, [0, 0, 0]) },
    ];
  }
  const bases = [{ role: backing.role, rgb: base }];
  if (backing.glow) bases.push({ role: "primary", over: "glow", rgb: composite(parseHex(colors.primary), GLOW_OPACITY, base) });
  return bases;
}

// Words need 4.5:1, decoration 3:1. The accent writes labels and amounts, so it counts as words.
const NEEDED = { text: 4.5, accent: 4.5, primary: 3 };

/** { state: "pass" | "low" | "scene", worst, failures } for the colors as this design draws them. */
export function contrastReport(colors, kind, config) {
  const backing = backingFor(kind, config);
  if (backing.type === "scene") return { state: "scene", worst: null, failures: [] };
  const pairs = [];
  for (const [role, needed] of Object.entries(NEEDED)) {
    for (const base of basesFor(colors, backing)) {
      // The starting screen's glow is drawn from the primary color: it is not measured against itself.
      if (base.over === "glow" && role === "primary") continue;
      const ratio = contrast(parseHex(colors[role]), base.rgb);
      pairs.push({ role, base: base.role, over: base.over, ratio, needed });
    }
  }
  const margin = (pair) => pair.ratio / pair.needed;
  pairs.sort((a, b) => margin(a) - margin(b));
  const failures = pairs.filter((pair) => pair.ratio < pair.needed);
  return { state: failures.length ? "low" : "pass", worst: pairs[0], failures };
}

/** The smallest change that makes the design pass: text first, its backing next, then the highlights. */
export function fixContrast(colors, kind, config) {
  const backing = backingFor(kind, config);
  if (backing.type === "scene") return { ...colors };
  const out = { ...colors };
  const rgbs = () => basesFor(out, backing).map((base) => base.rgb);
  if (minRatio(parseHex(out.text), rgbs()) < 4.5) {
    const [white, black] = [[255, 255, 255], [0, 0, 0]];
    out.text = toHex(minRatio(white, rgbs()) >= minRatio(black, rgbs()) ? white : black);
  }
  const darken = luminance(parseHex(out.text)) > 0.4;
  for (let i = 0; i < 100 && minRatio(parseHex(out.text), rgbs()) < 4.5; i++) {
    const [h, s, l] = rgbToHsl(parseHex(out[backing.role]));
    out[backing.role] = toHex(hslToRgb([h, s, Math.max(0, Math.min(100, l + (darken ? -1 : 1)))]));
  }
  // The glow mixes the primary color into the backing, so settle it first and measure after.
  for (const role of ["primary", "accent"]) {
    const bases = basesFor(out, backing).filter((base) => !(base.over === "glow" && role === "primary"));
    out[role] = toHex(liftToward(parseHex(out[role]), parseHex(out.text), bases.map((b) => b.rgb), NEEDED[role]));
  }
  return out;
}

// Median cut over 5-bit sRGB bins, weighted by alpha.
function histogram(pixels) {
  const bins = new Map();
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const alpha = pixels[i + 3];
    if (alpha < 128) continue;
    const key = ((pixels[i] >> 3) << 10) | ((pixels[i + 1] >> 3) << 5) | (pixels[i + 2] >> 3);
    let bin = bins.get(key);
    if (!bin) bins.set(key, (bin = { key, c: [key >> 10, (key >> 5) & 31, key & 31], w: 0, sum: [0, 0, 0] }));
    const weight = alpha / 255;
    bin.w += weight;
    for (let k = 0; k < 3; k++) bin.sum[k] += pixels[i + k] * weight;
  }
  return [...bins.values()].sort((a, b) => a.key - b.key);
}

function widest(box) {
  let best = { channel: 0, range: 0 };
  for (let channel = 0; channel < 3; channel++) {
    let min = 31;
    let max = 0;
    for (const bin of box) {
      min = Math.min(min, bin.c[channel]);
      max = Math.max(max, bin.c[channel]);
    }
    if (max - min > best.range) best = { channel, range: max - min };
  }
  return best;
}

function medianCut(bins, boxes = 8) {
  const out = [bins];
  while (out.length < boxes) {
    let pick = null;
    for (const [index, box] of out.entries()) {
      const { channel, range } = widest(box);
      if (!range) continue;
      const weight = box.reduce((sum, bin) => sum + bin.w, 0);
      const score = range * weight;
      const better =
        !pick ||
        score > pick.score ||
        (score === pick.score && (channel < pick.channel || (channel === pick.channel && box[0].key < pick.first)));
      if (better) pick = { index, channel, score, weight, first: box[0].key };
    }
    if (!pick) break;
    const sorted = out[pick.index].toSorted((a, b) => a.c[pick.channel] - b.c[pick.channel] || a.key - b.key);
    let seen = 0;
    let cut = 0;
    while (cut < sorted.length - 1 && seen + sorted[cut].w <= pick.weight / 2) seen += sorted[cut++].w;
    cut = Math.max(1, cut);
    out.splice(pick.index, 1, sorted.slice(0, cut), sorted.slice(cut));
  }
  return out;
}

/**
 * Colors from RGBA pixels: { colors, derived: Set of synthesized roles }, or null when nothing is
 * opaque enough to sample.
 */
export function extractPalette(pixels) {
  const bins = histogram(pixels);
  if (!bins.length) return null;
  const candidates = medianCut(bins)
    .map((box) => {
      const mass = box.reduce((sum, bin) => sum + bin.w, 0);
      const rgb = [0, 1, 2].map((k) => Math.round(box.reduce((sum, bin) => sum + bin.sum[k], 0) / mass));
      const [h, s, l] = rgbToHsl(rgb);
      return { rgb, mass, h, s, l, hex: toHex(rgb) };
    })
    .sort((a, b) => b.mass - a.mass || a.hex.localeCompare(b.hex));

  const derived = new Set(["background", "surface", "text"]);
  const chromatic = candidates.filter((c) => c.s >= 25);
  const top = chromatic[0] ?? candidates[0];
  let primary = top.rgb;
  let accent;
  let hue = top.h;
  let saturation = top.s;
  if (!chromatic.length) {
    hue = 255;
    saturation = 65;
    const light = Math.max(35, Math.min(65, top.l));
    primary = hslToRgb([hue, saturation, light]);
    accent = hslToRgb([(hue + 55) % 360, saturation, light]);
    derived.add("primary").add("accent");
  } else {
    const other = chromatic.find((c) => {
      const distance = hueDistance(c.h, hue);
      return distance >= 40 && distance <= 180;
    });
    if (other) accent = other.rgb;
    else {
      accent = hslToRgb([(hue + 55) % 360, top.s, top.l]);
      derived.add("accent");
    }
  }

  const total = bins.reduce((sum, bin) => sum + bin.w, 0);
  const byLightness = bins
    .map((bin) => ({ w: bin.w, l: rgbToHsl(bin.sum.map((v) => v / bin.w))[2] }))
    .sort((a, b) => a.l - b.l);
  let seen = 0;
  const median = byLightness.find((entry) => (seen += entry.w) >= total / 2)?.l ?? 0;
  const dark = median < 60;
  const baseSaturation = Math.min(22, saturation);
  const background = hslToRgb([hue, baseSaturation, dark ? 8 : 96]);
  const surface = hslToRgb([hue, baseSaturation, dark ? 16 : 100]);
  const bases = [background, surface];
  const text = minRatio([255, 255, 255], bases) >= minRatio([0, 0, 0], bases) ? [255, 255, 255] : [0, 0, 0];

  return {
    colors: {
      primary: toHex(liftToward(primary, text, bases, 4.5)),
      accent: toHex(liftToward(accent, text, bases, 4.5)),
      background: toHex(background),
      surface: toHex(surface),
      text: toHex(text),
    },
    derived,
  };
}
