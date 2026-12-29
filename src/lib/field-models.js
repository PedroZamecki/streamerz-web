// The solid things the particles build for chat: a crowd, a record, a rose, a heart, a train. Each is a list of parts
// that answer a place on their surface, the way it faces and its colour. Light is worked out here once, and places
// hidden behind others are left out, so drawing them costs the graphics card no more than a word does.
// `kind` says how a point moves once it is there: 2 a person, 3 a bar of sound, 4 turns with the wheel or the record,
// 5 a petal, 6 the heart, 7 a wheel of the train, 8 its rod, 9 smoke, 10 the train, 11 the track. What is after the
// point says which one of them it is. field.js has the movements.
import { AXLES, BARS } from "./field-size.js";

const TAU = Math.PI * 2;
const hex = (value) => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16));
const o = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 1, c: [0, 0, 0], k: 1, a: 255, flat: false };
function place(x, y, z, nx, ny, nz, c, k) {
  o.x = x; o.y = y; o.z = z; o.nx = nx; o.ny = ny; o.nz = nz; o.c = c; o.k = k; o.a = 255; o.flat = false;
}

const ball = (x, y, z, rx, ry, rz, c, k = 1) => [(rx * ry + ry * rz + rx * rz) / 3 * 12.6, (random) => {
  const up = random() * 2 - 1, turn = random() * TAU, flat = Math.sqrt(1 - up * up), a = Math.cos(turn) * flat, b = Math.sin(turn) * flat;
  place(x + a * rx, y + up * ry, z + b * rz, a, up, b, c, k);
}];
/** A tube along x or y, from `r` to `s` wide, closed at both ends. */
const tube = (axis, x, y, z, r, s, long, c, k = 1) => [(r + s) * Math.PI * long + (r * r + s * s) * Math.PI, (random) => {
  const side = (r + s) * long, ends = r * r + s * s, turn = random() * TAU, a = Math.cos(turn), b = Math.sin(turn);
  let along, far, na, nr;
  if (random() * (side + ends) < side) { along = random(); far = r + (s - r) * along; na = 0; nr = 1; }
  else { along = random() * ends < r * r ? 0 : 1; far = Math.sqrt(random()) * (along ? s : r); na = along * 2 - 1; nr = 0; }
  const l = (along - 0.5) * long;
  if (axis === "x") place(x + l, y + a * far, z + b * far, na, a * nr, b * nr, c, k);
  else place(x + a * far, y + l, z + b * far, a * nr, na, b * nr, c, k);
}];
const box = (x, y, z, w, h, d, c, k = 1) => [2 * (w * h + h * d + w * d), (random) => {
  const face = random() * (w * h + h * d + w * d), side = random() < 0.5 ? -1 : 1, u = random() - 0.5, v = random() - 0.5;
  if (face < w * h) place(x + u * w, y + v * h, z + side * d / 2, 0, 0, side, c, k);
  else if (face < w * h + h * d) place(x + side * w / 2, y + u * h, z + v * d, side, 0, 0, c, k);
  else place(x + u * w, y + side * h / 2, z + v * d, 0, side, 0, c, k);
}];

const SKIN = ["#ffd9b8", "#f0b58a", "#c98a5e", "#8d5a3b", "#5f3b28"].map(hex);
const CLOTHES = ["#9146ff", "#7a2ff0", "#b98aff", "#f4f1ff", "#53fc18", "#ff4d6d", "#25d0e8", "#ffc21a", "#5b3bd6", "#dcd2ff"].map(hex);
const HAIR = ["#2a1c18", "#5b3420", "#c9873a", "#e8c36a", "#a2371f", "#e85fae", "#3fb7ff"].map(hex);
/** Everybody who came along, in rows that rise to the back like the seats of a hall: `y` is where one stands. */
function crowd(random, wide) {
  // A narrow window sees the middle of them.
  wide = Math.max(wide, 2.4);
  const parts = [], rows = 9, all = 214, pick = (list) => list[Math.floor(random() * list.length)], jeans = hex("#4a4380");
  let left = all;
  for (let row = 0; row < rows; row += 1) {
    const many = row === rows - 1 ? left : Math.min(left, 19 + row), back = row / (rows - 1);
    left -= many;
    for (let i = 0; i < many; i += 1) {
      const s = 0.4 + random() * 0.07, x = ((i + 0.5 + (random() - 0.5) * 0.5) / many - 0.5) * 2 * wide * (0.98 + back * 0.42), z = 0.55 - back * 1.75, y = -0.94 + back * 1.06;
      // Which one it is says when it starts to run and how it hops.
      const k = 2 + 0.02 + 0.96 * Math.min(1, Math.max(0, 0.5 - x / wide / 3 + (random() - 0.5) * 0.35));
      const shirt = pick(CLOTHES), skin = pick(SKIN), up = random() > 0.45, sleeve = random() > 0.5 ? skin : shirt;
      parts.push(tube("y", x, y + s * 0.44, z, s * 0.1, s * 0.155, s * 0.36, shirt, k), ball(x, y + s * 0.62, z, s * 0.16, s * 0.07, s * 0.12, shirt, k), ball(x, y + s * 0.82, z, s * 0.115, s * 0.135, s * 0.115, skin, k),
        ball(x, y + s * 0.885, z - s * 0.025, s * 0.13, s * 0.1, s * 0.12, pick(HAIR), k),
        tube("y", x - s * 0.055, y + s * 0.13, z, s * 0.045, s * 0.05, s * 0.28, jeans, k), tube("y", x + s * 0.055, y + s * 0.13, z, s * 0.045, s * 0.05, s * 0.28, jeans, k));
      for (const side of [-1, 1]) parts.push(ball(x + side * s * (up ? 0.2 : 0.19), y + s * (up ? 0.76 : 0.45), z, s * 0.042, s * 0.18, s * 0.045, sleeve, k));
    }
  }
  return { parts, yaw: 0, pitch: 0 };
}

/** A record on its plate, with the sound standing around it. */
function record(random) {
  const black = hex("#23232b"), label = hex("#ff8a3c"), cream = hex("#fff0d0"), bars = BARS, low = hex("#1ed760"), high = hex("#7af0ff");
  const disc = [4.4, () => {
    const far = Math.sqrt(0.075 + random() * 0.925) * 0.74, turn = random() * TAU, groove = Math.sin(far * 210) * 0.5 + 0.5;
    place(Math.cos(turn) * far, Math.sin(turn) * far, 0.02, 0, 0, 1, black, 1);
    // Two fans of light lie on it and stay where they are while it turns.
    const shine = Math.pow(Math.abs(Math.cos(turn - 0.9)), 26) * 210 + groove * 34;
    o.c = [black[0] + shine, black[1] + shine, black[2] + shine * 1.08]; o.flat = true;
  }];
  const middle = [0.75, () => {
    const far = Math.sqrt(random()) * 0.24, turn = random() * TAU, slice = Math.floor(turn / TAU * 6) % 2;
    place(Math.cos(turn) * far, Math.sin(turn) * far, 0.03, 0, 0, 1, far < 0.028 ? black : far > 0.21 || (slice && far > 0.09) ? cream : label, 4); o.flat = true;
  }];
  const sound = [6.5, () => {
    const bar = Math.floor(random() * bars), turn = (bar + 0.2 + random() * 0.6) / bars * TAU, tall = random(), far = 0.9 + (random() - 0.5) * 0.05;
    place(Math.cos(turn) * far, Math.sin(turn) * far, tall * 0.95, 0, 0, 1, [0, 1, 2].map((i) => low[i] + (high[i] - low[i]) * tall), 3 + (bar + 0.5) / bars); o.flat = true;
  }];
  const arm = hex("#d4d4dc");
  return { parts: [disc, middle, sound, tube("x", 0.02, 0.03, 0.05, 0.016, 0.016, 0.03, arm)], yaw: 0, pitch: -0.98 };
}

/** A rose by its mathematics: one long petal, wound into itself. */
function rose(random) {
  const red = hex("#e3122f"), dark = hex("#7c0318"), pink = hex("#ff6b7f"), green = hex("#2f8f45"), leaf = hex("#43b05c");
  const flower = [9, () => {
    const u = Math.pow(random(), 0.6), turn = (-2 + random() * 17) * Math.PI;
    const phi = Math.PI / 2 * Math.exp(-turn / (8 * Math.PI)), wave = 1 - ((3.6 * turn % TAU + TAU) % TAU) / Math.PI;
    const edge = 1 - 0.5 * (1.25 * wave * wave - 0.25) ** 2, curl = 1.95653 * u * u * (1.27689 * u - 1) ** 2 * Math.sin(phi);
    const far = edge * (u * Math.sin(phi) + curl * Math.cos(phi)), up = edge * (u * Math.cos(phi) - curl * Math.sin(phi));
    const x = Math.sin(turn) * far, d = Math.cos(turn) * far, rim = Math.pow(u, 9);
    // Seen a little from above.
    const y = up * 0.86 + d * -0.5, z = up * 0.5 + d * 0.86;
    place(x * 0.82, y * 0.82 + 0.12, z * 0.82 - 0.15, x * 0.6, 0.55, 0.62, red, 1);
    const deep = Math.min(1, u * 1.05) ** 2.2;
    o.c = [0, 1, 2].map((i) => (dark[i] + (red[i] - dark[i]) * deep) * (0.8 + 0.35 * Math.cos(turn * 1.3)) + (pink[i] - red[i]) * rim * 0.75);
    o.flat = true;
  }];
  const stem = [0.8, () => {
    const down = random(), turn = random() * TAU, bend = Math.sin(down * 2.4) * 0.09;
    place(bend + Math.cos(turn) * 0.028, 0.02 - down * 1.02, -0.2 + Math.sin(turn) * 0.028, Math.cos(turn), 0, Math.sin(turn), green, 1);
  }];
  const leaves = [-1, 1].map((side) => [0.5, () => {
    const along = random(), across = (random() * 2 - 1) * Math.sin(along * Math.PI) ** 0.8 * 0.095;
    place(0.07 + side * along * 0.36, -0.86 + (side > 0 ? 0.12 : 0) + along * 0.14 + across, -0.12 + Math.abs(across) * 0.8, 0, 0.5, 0.7, Math.abs(across) < 0.008 ? green : leaf, 1);
  }]);
  // Loose petals, each small and around nothing: the movement gives them their way down.
  const petals = [2.2, () => {
    const which = Math.floor(random() * 90), turn = random() * TAU, far = Math.sqrt(random()) * (0.035 + which % 5 * 0.006), x = Math.cos(turn) * far, y = Math.sin(turn) * far * 1.3;
    place(x, y, (x * x + y * y) * 9, 0, 0.3, 1, which % 3 ? red : pink, 5 + (which + 0.5) / 90); o.flat = true;
  }];
  return { parts: [flower, stem, ...leaves, petals], yaw: 0, pitch: 0 };
}

function heart(random) {
  const red = hex("#ff2447");
  const f = (x, y, z) => { const a = x * x + 2.25 * z * z + y * y - 1; return a * a * a - x * x * y * y * y - 0.1125 * z * z * y * y * y; };
  const skin = () => {
    // Straight out from its middle to the skin.
    const up = random() * 2 - 1, turn = random() * TAU, flat = Math.sqrt(1 - up * up), a = Math.cos(turn) * flat, b = Math.abs(Math.sin(turn)) * flat;
    let near = 0, far = 1.6;
    for (let i = 0; i < 10; i += 1) { const m = (near + far) / 2; if (f(a * m, up * m, b * m) < 0) near = m; else far = m; }
    const x = a * near, y = up * near, z = b * near;
    // The way it faces is the slope of the sum. Level with its middle that is nothing, so what is left of it is by hand.
    const w = x * x + 0.1125 * z * z, all = x * x + y * y + 2.25 * z * z - 1, q = Math.abs(y) < 0.05 ? w ** (2 / 3) : all * all, by = Math.abs(y) < 0.05 ? 1 : y * y;
    let nx = 6 * q * x, ny = 6 * q * y - 3 * w * by, nz = 13.5 * q * z;
    if (Math.abs(y) >= 0.05) { nx -= 2 * x * y * y * y; nz -= 0.225 * z * y * y * y; }
    const n = Math.hypot(nx, ny, nz) || 1;
    place(x * 0.78, y * 0.78 - 0.08, z * 0.78, nx / n, ny / n, nz / n, red, 6);
    // Skin that is farther out, or leans away, is more of it for the same piece of the way out.
    return near * near / Math.max(0.15, (nx * a + ny * up + nz * b) / n);
  };
  return { yaw: 0, pitch: 0, parts: [[1, () => { for (let i = 0; i < 5 && skin() < random() * 2; i += 1); }]] };
}

/** It goes to the left: an engine and as many wagons as the window is wide. */
const GROUND = -0.72;
function train(random, wide) {
  const k = 10 + 0.5 / 8, body = hex("#a565ff"), dark = hex("#5a468f"), gold = hex("#ffc233"), cream = hex("#fff2d6"), iron = hex("#6f6a85"), red = hex("#ff3358"), parts = [];
  const wheel = (x, r, axleIdx, spokes, rimColor, spokeColor) => {
    const which = 7 + (axleIdx + 0.5) / AXLES.length, y = GROUND + r;
    parts.push([r * 1.15, () => { const turn = random() * TAU, far = r - random() * (r * 0.22); place(x + Math.cos(turn) * far, y + Math.sin(turn) * far, 0.33, 0, 0.2, 1, random() < 0.3 ? gold : rimColor, which); }]);
    parts.push([r * 0.85, () => { const turn = Math.floor(random() * spokes) / spokes * TAU, far = random() * r; const side = (random() - 0.5) * 0.028; place(x + Math.cos(turn) * far - Math.sin(turn) * side, y + Math.sin(turn) * far + Math.cos(turn) * side, 0.32, 0, 0.2, 1, spokeColor, which); }]);
    parts.push(tube("x", x, y, 0.33, r * 0.22, r * 0.22, 0.05, gold, which));
  };
  parts.push(tube("x", -0.42, 0.02, 0, 0.27, 0.27, 1.12, body, k), tube("x", -1.06, 0.02, 0, 0.29, 0.285, 0.2, dark, k), ball(-1.16, 0.02, 0, 0.05, 0.24, 0.24, dark, k), tube("x", -1.21, 0.02, 0, 0.05, 0.05, 0.05, gold, k));
  for (const x of [-0.9, -0.5, -0.1]) parts.push(tube("x", x, 0.02, 0, 0.279, 0.279, 0.035, gold, k));
  parts.push(tube("y", -1.02, 0.43, 0, 0.075, 0.13, 0.3, dark, k), tube("y", -1.02, 0.58, 0, 0.145, 0.145, 0.045, gold, k), tube("y", -0.55, 0.32, 0, 0.09, 0.09, 0.12, gold, k), ball(-0.55, 0.38, 0, 0.09, 0.08, 0.09, gold, k), tube("y", -0.2, 0.31, 0, 0.05, 0.03, 0.12, gold, k));
  parts.push(tube("x", -1.13, 0.37, 0, 0.075, 0.075, 0.09, gold, k), ball(-1.185, 0.37, 0, 0.03, 0.065, 0.065, cream, k));
  // The cab, with a window one can look through.
  parts.push(box(0.38, -0.06, 0, 0.5, 0.42, 0.62, body, k), box(0.165, 0.33, 0, 0.07, 0.4, 0.62, body, k), box(0.595, 0.33, 0, 0.07, 0.4, 0.62, body, k), box(0.38, 0.56, 0, 0.62, 0.06, 0.74, gold, k), box(0.38, 0.17, 0.311, 0.36, 0.03, 0.02, gold, k));
  parts.push(box(-0.3, -0.27, 0, 1.75, 0.09, 0.5, dark, k), box(-1.17, -0.33, 0, 0.07, 0.13, 0.66, red, k));
  for (let i = 0; i < 6; i += 1) parts.push([0.05, () => { const u = random(), z = (i / 5 - 0.5) * 0.6; place(-1.2 - u * 0.2, -0.4 - u * 0.24 + random() * 0.015, z * (1 - u * 0.5) + random() * 0.03, -0.6, 0.4, 0.6, gold, k); }]);
  AXLES.slice(0, 4).forEach(([x, r], i) => wheel(x, r, i, 8, red, gold));
  parts.push(box(-0.12, GROUND + 0.235, 0.38, 1.1, 0.045, 0.03, cream, 8));
  // The wagons carry the four platforms' colours; each car and each wheel moves.
  const paints = ["#53fc18", "#ff0f3c", "#22dbe8", "#ffc233"].map(hex);
  for (let i = 0, x = 1.13; x < wide * 1.6 && i < 4; i += 1, x += 0.98) {
    const car = 10 + (i + 1.5) / 8;
    parts.push(box(x, -0.13, 0, 0.86, 0.6, 0.6, paints[i], car), box(x, 0.2, 0, 0.92, 0.05, 0.68, cream, car), box(x, -0.46, 0, 0.8, 0.07, 0.5, dark, car), box(x - 0.47, -0.3, 0, 0.1, 0.05, 0.08, iron, car));
    for (const side of [-0.25, 0, 0.25]) parts.push([0.09, () => { place(x + side + (random() - 0.5) * 0.17, 0.02 + (random() - 0.5) * 0.19, 0.31, 0, 0.2, 1, cream, car); o.c = [255, 226, 150]; o.flat = true; }]);
    for (const [s, side] of [-0.26, 0.26].entries()) wheel(x + side, 0.13, 4 + i * 2 + s, 6, iron, gold);
  }
  const long = wide * 3.4;
  for (const z of [0.33, -0.33]) parts.push([long * 0.07, () => place((random() - 0.5) * long, GROUND - 0.02 * random(), z + (random() - 0.5) * 0.04, 0, 1, 0.2, iron, 1)]);
  parts.push([long * 0.16, () => { const which = Math.floor(random() * Math.floor(long / 0.26)); place((which * 0.26) - long / 2 + random() * 0.1, GROUND - 0.05, (random() - 0.5) * 0.95, 0, 0.9, 0.4, hex("#8a6a4c"), 11); }]);
  parts.push([2.6, () => {
    const which = Math.floor(random() * 26), up = random() * 2 - 1, turn = random() * TAU, flat = Math.sqrt(1 - up * up), far = 0.13 * Math.cbrt(random());
    place(Math.cos(turn) * flat * far, up * far, Math.sin(turn) * flat * far, 0, 0, 1, [0, 0, 0], 9 + (which + 0.5) / 26);
    const light = 178 + up * 60; o.c = [light, light - 6, light + 8]; o.a = 120; o.flat = true;
  }]);
  return { parts, yaw: 0.52, pitch: 0.1 };
}

export const MODELS = { crowd, record, rose, heart, train };

/** Fills every place that isn't the wall's. `size` is half the height of the thing, in the window's own measure. */
export function build(name, { many, wall, wide, size, day, random, put }) {
  const { parts, yaw, pitch } = MODELS[name](random, wide / size);
  let sum = 0;
  const ends = parts.map(([area]) => (sum += area));
  const pick = () => {
    const at = random() * sum;
    let low = 0, high = ends.length - 1;
    while (low < high) { const mid = (low + high) >> 1; if (ends[mid] < at) low = mid + 1; else high = mid; }
    parts[low][1](random);
  };
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), far = 2.7 / size;
  // The same turn the shader gives it, to see what is in front of what.
  const turned = (x, y, z) => { const a = cy * x - sy * z, b = sy * x + cy * z; return [a, cp * y - sp * b, sp * y + cp * b]; };
  const CELLS = 230, half = 3.2, row = Math.ceil(half * 2 * CELLS), front = new Float32Array(row * Math.ceil(2.6 * CELLS)).fill(-9);
  const cell = ([x, y, z]) => {
    const zoom = far / (far - z), a = Math.floor((x * zoom + half) * CELLS), b = Math.floor((y * zoom + 1.3) * CELLS);
    return a < 0 || a >= row || b < 0 || b * row >= front.length ? -1 : b * row + a;
  };
  const solid = (k) => k < 3 || k >= 10 || k === 4 || (k >= 6 && k < 7);
  for (let i = 0; i < many * 0.9; i += 1) {
    pick();
    if (!solid(o.k) || o.k >= 11) continue;
    const seen = turned(o.x, o.y, o.z), at = cell(seen);
    if (at >= 0 && seen[2] > front[at]) front[at] = seen[2];
  }
  const c = [0, 0, 0], soft = name === "crowd" ? 0.05 : 0.07;
  for (let i = 0; i < many; i += 1) {
    if (i % wall === 0) continue;
    for (let go = 0; go < 14; go += 1) {
      pick();
      if (!solid(o.k)) break;
      const seen = turned(o.x, o.y, o.z), at = cell(seen);
      if (at < 0 || seen[2] > front[at] - soft) break;
    }
    if (o.flat) { c[0] = o.c[0]; c[1] = o.c[1]; c[2] = o.c[2]; }
    else {
      const [nx, ny, nz] = turned(o.nx, o.ny, o.nz), n = Math.hypot(nx, ny, nz) || 1;
      const lit = Math.max(0, (nx * -0.42 + ny * 0.62 + nz * 0.66) / n), shine = Math.pow(Math.max(0, (nx * -0.25 + ny * 0.42 + nz * 0.87) / n), 22) * 130;
      const base = (day ? 0.5 : 0.24) + lit * (day ? 0.62 : 0.92);
      for (let j = 0; j < 3; j += 1) c[j] = o.c[j] * base + shine;
    }
    for (let j = 0; j < 3; j += 1) c[j] = Math.min(255, Math.max(0, c[j]));
    put(i, o.x * size, o.y * size, o.z * size, o.k, c, o.a);
  }
  return { yaw, pitch };
}
