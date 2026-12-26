// Works out where every particle belongs, away from the page: hundreds of thousands of points would hold up its
// scrolling. field.js sends the pixels of a shape and puts what comes back on the graphics card.
import { BARS, SIDE, WALL_EVERY } from "./field-size.js";

const total = SIDE * SIDE;
let dice = 9;
const random = () => {
  dice = (dice + 0x6d2b79f5) | 0;
  let mix = Math.imul(dice ^ (dice >>> 15), 1 | dice);
  mix = (mix + Math.imul(mix ^ (mix >>> 7), 61 | mix)) ^ mix;
  return ((mix ^ (mix >>> 14)) >>> 0) / 4294967296;
};
const hex = (value) => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16));

// A fixed shuffle: any first part of the particles draws the whole shape, so a slow computer just gets fewer.
const order = new Uint32Array(total);
for (let i = 0; i < total; i += 1) order[i] = i;
for (let i = total - 1; i > 0; i -= 1) {
  const j = Math.floor(random() * (i + 1)), kept = order[i];
  order[i] = order[j];
  order[j] = kept;
}

let goals = new Float32Array(0), tints = new Uint8Array(0);

function put(i, x, y, z, kind, rgb, alpha) {
  const at = i * 4;
  goals[at] = x; goals[at + 1] = y; goals[at + 2] = z; goals[at + 3] = kind;
  tints[at] = rgb[0]; tints[at + 1] = rgb[1]; tints[at + 2] = rgb[2]; tints[at + 3] = alpha;
}

/** The wall: a grid of dim lights across the whole window, bent like a big screen. Or the floor below a shape. */
function wall(many, { wide, day, floor }) {
  const ink = day ? [161, 161, 170] : [113, 113, 122];
  const cells = total / WALL_EVERY;
  const across = Math.round(Math.sqrt(cells * wide * (floor ? 1 : 2.9 / 3.1))), down = Math.floor(cells / across);
  for (let i = 0; i < many; i += WALL_EVERY) {
    const cell = Math.floor(order[i] / WALL_EVERY);
    const x = (cell % across) / across - 0.5, y = Math.floor(cell / across) / down - 0.5;
    if (floor) put(i, x * wide * 4.4, -0.98, y * 5 - 0.9, 0, ink, 255);
    else put(i, x * wide * 2.9, y * 3.1, -0.55 + x * x * 1.5, 0, ink, 255);
  }
}

const DUST = [161, 161, 170];
/** Every pixel that is drawn is a place. `ink` paints every point the same; without it they keep the picture's colours. */
function plot(many, { pixels, width, height, unit, wide, lift, ink, deep = 0, thick = 0.16, loose = 0.9 }) {
  const p = new Uint8ClampedArray(pixels);
  // Black logos would vanish on the dark page: their black turns white, their colours stay.
  if (lift) for (let i = 0; i < p.length; i += 4) if (p[i + 3] && p[i] + p[i + 1] + p[i + 2] < 90) p[i] = p[i + 1] = p[i + 2] = 245;
  const full = new Uint32Array(width * height);
  let count = 0;
  for (let i = 3, n = 0; i < p.length; i += 4, n += 1) if (p[i] > 110) full[count++] = n;
  const rgb = [0, 0, 0];
  for (let i = 0, n = 0; i < many; i += 1) {
    if (i % WALL_EVERY === 0) continue;
    n += 1;
    if (!count || random() < 0.035) {
      // Dust: a few points stay loose, in front and behind, so the space has depth.
      put(i, (random() - 0.5) * wide * 2.6, (random() - 0.5) * 2.4, (random() - 0.55) * 2.6, 1, ink ?? DUST, 120);
      continue;
    }
    const pixel = full[Math.floor(order[i] / total * count)], c = pixel * 4;
    if (!ink) { rgb[0] = p[c]; rgb[1] = p[c + 1]; rgb[2] = p[c + 2]; }
    const color = ink ?? rgb;
    const shine = deep ? (color[0] * 0.3 + color[1] * 0.59 + color[2] * 0.11) / 255 - 0.35 : 0;
    put(i, (pixel % width + 0.5 + (random() - 0.5) * loose - width / 2) * unit,
      (height / 2 - Math.floor(pixel / width) - 0.5 + (random() - 0.5) * loose) * unit,
      (n % 5 < 3 ? -random() * 0.06 : -random()) * thick + shine * deep, 1, color, 255);
  }
}

const PAINTS = ["#9146ff", "#fafafa", "#53fc18", "#3f3f46", "#ff0033", "#fafafa", "#25f4ee", "#3f3f46"].map(hex);
function wheel(many, { size }) {
  for (let i = 0; i < many; i += 1) {
    if (i % WALL_EVERY === 0) continue;
    const angle = random() * Math.PI * 2, part = angle / Math.PI * 4;
    const far = part % 1 < 0.03 ? random() : Math.sqrt(0.1 + random() * 0.9);
    put(i, Math.cos(angle) * far * size, Math.sin(angle) * far * size, (random() - 0.5) * 0.08 + (1 - far) * 0.12, 1, PAINTS[Math.floor(part) % 8], 255);
  }
}

function bars(many, { w, h }) {
  const rgb = [0, 0, 0];
  for (let i = 0; i < many; i += 1) {
    if (i % WALL_EVERY === 0) continue;
    const bar = Math.floor(random() * BARS), mix = bar / BARS;
    rgb[0] = 30 + 130 * mix; rgb[1] = 215 - 90 * mix; rgb[2] = 96 + 150 * mix;
    put(i, ((bar + 0.16 + random() * 0.68) / BARS - 0.5) * w, (random() - 0.5) * h, (random() - 0.5) * 0.1, 2.1 + bar, rgb, 255);
  }
}

const SHAPES = { plot, wheel, bars };
self.addEventListener("message", ({ data }) => {
  const many = data.rows * SIDE;
  // The arrays go back and forth instead of being made again for every shape.
  goals = data.goals?.length === many * 4 ? data.goals : new Float32Array(many * 4);
  tints = data.tints?.length === many * 4 ? data.tints : new Uint8Array(many * 4);
  wall(many, data);
  SHAPES[data.kind](many, data);
  self.postMessage({ job: data.job, rows: data.rows, goals, tints }, [goals.buffer, tints.buffer]);
});
