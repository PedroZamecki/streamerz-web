// The particle field behind the page. Every point lives on the GPU: two textures hold where it is and how fast it
// goes, a fragment shader moves them all, and the page only says where each one should end up (field-worker.js).
// The numbers are kept as the bits of floats in whole-number textures, which every WebGL2 device can draw into;
// float textures need an extension that iPhones don't always have.
// An element with [data-field] is a shape: its own text, a picture or logos. The particles stay with the page: they
// belong to a shape's place on it, the canvas scrolls with it, and between two shapes the scroll itself is what flies
// them (field-scroll.js), so there is nothing to catch up with. Every shape is worked out before it is needed.
// Nothing runs while no shape is on screen, and with reduced motion each shape is drawn once.

import { between } from "./field-scroll.js";
import { BARS, SIDE } from "./field-size.js";

const FAR = 2.7;
// How much of the window's height the canvas is taller than it, as in Field.astro.
const TALLER = 1.25;

// How far a particle is between two shapes. They leave one after the other, not as a block.
const PART = `
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float part(vec2 at, float mixed) { return smoothstep(0., 1., clamp(mixed * 1.6 - hash(at.yx + 3.) * .6, 0., 1.)); }`;

const QUAD = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0., 1.); }`;

const MOVE = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;
uniform usampler2D uPos, uVel;
uniform sampler2D uGoal, uNext, uCamera;
uniform float uTime, uStep, uSince, uTurn, uEmit, uMix, uMixed;
uniform vec2 uFloor;
uniform vec4 uPlace, uPlaced, uSeen;
uniform bool uStill;
uniform vec4 uPointer, uSource, uShock[4];
uniform float uBars[${BARS}];
layout(location = 0) out uvec4 oPos;
layout(location = 1) out uvec4 oVel;

${PART}
vec3 flow(vec3 p, float t) {
  vec3 a = vec3(sin(p.z * 2.3 + t) + cos(p.y * 1.9 - t), sin(p.x * 2.1 - t) + cos(p.z * 2.6 + t), sin(p.y * 2.4 + t) + cos(p.x * 1.7 - t));
  p = p * 2.7 + a * .6;
  return a + .5 * vec3(sin(p.z + t) + cos(p.y), sin(p.x) + cos(p.z - t), sin(p.y) + cos(p.x + t));
}

// A shape's own place for a particle, before it is put on the page.
vec3 own(vec4 goal, vec2 seen) {
  vec3 aim = goal.xyz;
  if (seen.x > 0.) aim.z += (dot(texture(uCamera, .5 - goal.xy / seen).rgb, vec3(.3, .59, .11)) - .45) * .7;
  if (goal.w > 1.5) aim.y *= uBars[clamp(int(goal.w) - 2, 0, ${BARS - 1})];
  return aim;
}

void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec4 pos = uintBitsToFloat(texelFetch(uPos, at, 0)), vel = uintBitsToFloat(texelFetch(uVel, at, 0));
  vec4 goal = texelFetch(uGoal, at, 0), next = texelFetch(uNext, at, 0);
  float seed = hash(gl_FragCoord.xy), other = hash(gl_FragCoord.yx + 7.);
  float t = part(gl_FragCoord.xy, uMix);
  vec3 aim;
  bool wall = goal.w < .5;
  float heat = pos.w * exp(-uStep * 1.1);

  if (wall) {
    aim = mix(goal.xyz, next.xyz, t);
    aim.z += .02 * sin(aim.x * 3. + uTime * .7) * cos(aim.y * 2. - uTime * .5) + mix(uFloor.x, uFloor.y, t) * .05 * sin(aim.x * 2.4 + aim.z * 3. + uTime);
  } else {
    // The page moved, or the shape did: the particle was carried along. Only what is left is a flight.
    vec2 place = mix(uPlace.xy, uPlace.zw, t);
    pos.xy += place - mix(uPlaced.xy, uPlaced.zw, part(gl_FragCoord.xy, uMixed));
    aim = mix(own(goal, uSeen.xy), own(next, uSeen.zw), t);
    float c = cos(uTurn), s = sin(uTurn);
    aim.xy = mat2(c, s, -s, c) * aim.xy + place;
    aim += flow(aim * 1.4, uTime * .35) * (.0022 + .8 * t * (1. - t));
  }

  if (uStill) {
    oPos = floatBitsToUint(vec4(aim, 0.));
    oVel = uvec4(0u);
    return;
  }

  float ready = clamp((uSince - seed * .5) / .75, 0., 1.);
  ready *= ready;
  float pull = mix(3., wall ? 46. : 78., ready), drag = mix(2.2, wall ? 9. : 13.5, ready);
  vec3 force = (aim - pos.xyz) * pull;
  if (ready < 1.) force += flow(pos.xyz * 1.3, uTime * .5) * 1.9 * (1. - ready);

  vec2 away = pos.xy - uPointer.xy;
  float near = exp(-dot(away, away) / (uPointer.z * uPointer.z)) * uPointer.w;
  force.xy += normalize(away + 1e-4) * near * 26.;
  force.z += near * (wall ? -14. : 34. * (seed - .3));

  for (int i = 0; i < 4; i++) {
    float age = uTime - uShock[i].z;
    if (uShock[i].w == 0. || age < 0. || age > 2.5) continue;
    vec2 d = pos.xy - uShock[i].xy;
    // Multiplied, never pow(): of a number below zero it is "not a number" on Apple's chips, and the point is gone.
    float off = length(d) - age * 2.1;
    float ring = exp(-off * off * 55.) * exp(-age * 1.3) * uShock[i].w;
    force.xy += normalize(d + 1e-4) * ring * 22.;
    force.z += ring * (wall ? 46. : 60. * (seed - .35));
    heat = min(1., heat + abs(ring) * (wall ? .3 : .12));
  }

  vel.xyz = (vel.xyz + force * uStep) * exp(-drag * uStep);
  pos.xyz += vel.xyz * uStep;

  if (!wall && other < uEmit) {
    vec3 r = vec3(hash(gl_FragCoord.xy + uTime), hash(gl_FragCoord.yx + uTime), seed) - .5;
    pos.xyz = uSource.xyz + r * vec3(1.6, uSource.w, .9);
    vel.xyz = vec3(-sign(uSource.x) * (3. + 5. * seed), 0., 0.);
    heat = 1.;
  }
  oPos = floatBitsToUint(vec4(pos.xyz, heat));
  oVel = floatBitsToUint(vel);
}`;

const SHOW = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;
uniform usampler2D uPos;
uniform sampler2D uTint, uTintNext, uGoal, uNext, uCamera;
uniform vec2 uTilt, uThick;
uniform vec3 uView;
uniform float uDot, uBlur, uWall, uTime, uMix;
uniform vec4 uPointer, uPlace, uSeen;
uniform vec3 uHot;
out vec4 vTint;
out float vSize;
${PART}
vec3 seen(vec4 goal, vec2 size, vec3 tint) { return size.x > 0. ? texture(uCamera, .5 - goal.xy / size).rgb : tint; }
void main() {
  ivec2 at = ivec2(gl_VertexID % ${SIDE}, gl_VertexID / ${SIDE});
  vec4 pos = uintBitsToFloat(texelFetch(uPos, at, 0));
  vec4 goal = texelFetch(uGoal, at, 0), next = texelFetch(uNext, at, 0);
  vec4 tint = texelFetch(uTint, at, 0), tintNext = texelFetch(uTintNext, at, 0);
  bool wall = goal.w < .5;
  float t = part(vec2(at) + .5, uMix);
  if (!wall) { tint.rgb = seen(goal, uSeen.xy, tint.rgb); tintNext.rgb = seen(next, uSeen.zw, tintNext.rgb); }
  tint = mix(tint, tintNext, t);
  float thick = mix(uThick.x, uThick.y, t);
  // A shape leans around its own middle, so it stays where the page has it.
  vec2 middle = wall ? vec2(0) : mix(uPlace.xy, uPlace.zw, t);
  vec3 p = pos.xyz;
  p.xy -= middle;
  p.xz = mat2(cos(uTilt.x), sin(uTilt.x), -sin(uTilt.x), cos(uTilt.x)) * p.xz;
  p.yz = mat2(cos(uTilt.y), sin(uTilt.y), -sin(uTilt.y), cos(uTilt.y)) * p.yz;
  p.xy += middle;
  float depth = ${FAR.toFixed(1)} - p.z;
  float zoom = ${FAR.toFixed(1)} / max(depth, .05);
  gl_Position = vec4(p.x * zoom / uView.x, p.y * zoom / uView.y - uView.z, 0., 1.);
  float size = uDot * zoom * (wall ? .8 : 1.);
  float soft = size + max(0., abs(p.z) - .05) * uBlur * zoom;
  vSize = max(soft, 1.);
  gl_PointSize = depth < .3 ? 0. : vSize;
  // Light falls from above and a glint crosses now and then; the back of a shape is in its own shadow.
  float lit = 1.;
  if (!wall && thick > 0.) {
    float front = clamp(mix(goal.z, next.z, t) / thick + 1., 0., 1.);
    float across = sin(p.x * .9 + p.y * .7 - uTime * .55);
    float glint = exp(-across * across * 9.);
    vec2 away = pos.xy - uPointer.xy;
    lit = mix(.12, .8, front * front) + .34 * glint * front + .5 * exp(-dot(away, away) * 6.) * uPointer.w;
  }
  float light = lit * tint.a * min(1., size / soft * sqrt(size / soft)) * min(1., size) * (wall ? uWall * smoothstep(-3.6, -1., p.z) : 1.);
  vTint = vec4(mix(tint.rgb, uHot, min(1., pos.w * 1.2)), min(1., light * (1. + pos.w * 1.5)));
}`;

const PAINT = `#version 300 es
precision mediump float;
uniform float uCover;
in vec4 vTint;
in float vSize;
out vec4 color;
void main() {
  float round = vSize < 2.5 ? 1. : 1. - smoothstep(.5 - 1. / vSize, .5, length(gl_PointCoord - .5));
  float a = vTint.a * round;
  color = vec4(vTint.rgb * a, a * uCover);
}`;

const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
const hex = (value) => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16));

function program(gl, vertex, fragment) {
  const made = gl.createProgram();
  for (const [kind, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(kind);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(made, shader);
  }
  gl.linkProgram(made);
  if (!gl.getProgramParameter(made, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(made) || "shader");
  const places = {};
  return { made, at: (name) => (places[name] ??= gl.getUniformLocation(made, name)) };
}

/** Starts the field on a canvas. Returns null when this browser can't run it. */
export function startField(canvas) {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, powerPreference: "high-performance" });
  if (!gl || typeof Worker !== "function") return null;

  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const light = matchMedia("(prefers-color-scheme: light)");
  const root = document.documentElement;
  const shapes = [...document.querySelectorAll("[data-field]")].map((element) => ({ element, plain: null, held: null, asked: 0, holds: 0, fresh: false }));
  const worker = new Worker(new URL("./field-worker.js", import.meta.url), { type: "module" });
  const pad = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const pictures = new Map();

  let move, show, spare, state, cameraTexture;
  const most = innerWidth < 700 ? SIDE / 4 : SIDE;
  const total = most * SIDE;
  let rows = most;
  let across = 1, wide = 1, tall = 1, ratio = 1, lead = 0, anchor = NaN, before = 0;
  let active = null, since = 0, clock = 0, last = 0, frame = 0, flip = 0, proven = false, over = false;
  // The two shapes the window is between, how far along, and where that was when the particles were last moved.
  let from = null, to = null, mixed = 0, lean = 0, scrollAt = -1e3, placed = null;
  let turn = 0, turning = null, emit = 0, source = [2, 0, 0, 1], hot = [1, 1, 1], tilt = [0, 0];
  let shocks = [], levels = null, camera = null;
  const pointer = { x: 9, y: 9, force: 0, wanted: 0 };
  const bars = new Float32Array(BARS).fill(0.05);

  const isLight = () => (root.dataset.theme ? root.dataset.theme === "light" : light.matches);
  const unit = () => 2 / tall;

  function texture(format, kind, data) {
    const made = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, made);
    for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
    gl.texImage2D(gl.TEXTURE_2D, 0, format, SIDE, most, 0, format === gl.RGBA32UI ? gl.RGBA_INTEGER : gl.RGBA, kind, data);
    return made;
  }

  function setup() {
    move = program(gl, QUAD, MOVE);
    show = program(gl, SHOW, PAINT);
    const start = new Float32Array(total * 4);
    for (let at = 0; at < start.length; at += 4) {
      const angle = Math.random() * 6.283, far = 0.3 + Math.random() * 2.4;
      start[at] = Math.cos(angle) * far * 1.6;
      start[at + 1] = Math.sin(angle) * far;
      start[at + 2] = (Math.random() - 0.6) * 2.2;
    }
    const bits = new Uint32Array(start.buffer), nothing = new Uint32Array(total * 4);
    state = [0, 1].map(() => {
      const pos = texture(gl.RGBA32UI, gl.UNSIGNED_INT, bits), vel = texture(gl.RGBA32UI, gl.UNSIGNED_INT, nothing);
      const buffer = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pos, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, vel, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("framebuffer");
      return { pos, vel, buffer };
    });
    cameraTexture = texture(gl.RGBA8, gl.UNSIGNED_BYTE, null);
    for (const key of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, key, gl.LINEAR);
    spare = gl.createVertexArray();
    gl.bindVertexArray(spare);
    textures = [];
    placed = null;
    for (const shape of shapes) { shape.plain = shape.held = null; shape.fresh = false; }
  }

  // ---- shapes: each draws itself on the pad, and its pixels become places for the particles ----

  /** The lines of an element as the browser laid them out, so the points land on the very same letters. */
  function lines(element, box) {
    const found = [];
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const style = getComputedStyle(node.parentElement);
      for (const word of node.data.matchAll(/\S+/g)) {
        range.setStart(node, word.index);
        range.setEnd(node, word.index + word[0].length);
        const rect = range.getBoundingClientRect();
        found.push({ text: word[0], x: rect.left - box.left, y: rect.top - box.top, h: rect.height, style });
      }
    }
    return found;
  }

  function drawElement(element, box, scale) {
    pad.scale(scale, scale);
    pad.fillStyle = "#fff";
    pad.textBaseline = "alphabetic";
    for (const { text, x, y, h, style } of lines(element, box)) {
      pad.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      pad.letterSpacing = style.letterSpacing === "normal" ? "0px" : style.letterSpacing;
      const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = pad.measureText(text);
      pad.fillText(text, x, y + (h - up - down) / 2 + up);
    }
  }

  function drawWords(words, box, scale) {
    pad.scale(scale, scale);
    pad.fillStyle = "#fff";
    pad.textAlign = "center";
    pad.textBaseline = "middle";
    const family = getComputedStyle(document.body).fontFamily;
    let size = box.height * 0.6;
    pad.font = `800 ${size}px ${family}`;
    size *= Math.min(1, (box.width * 0.96) / pad.measureText(words).width);
    pad.font = `800 ${size}px ${family}`;
    pad.fillText(words, box.width / 2, box.height / 2);
  }

  async function picture(url) {
    if (!pictures.has(url)) {
      const image = new Image();
      image.src = url;
      pictures.set(url, image.decode().then(() => image));
    }
    return pictures.get(url);
  }

  function drawInside(image, box, x, y, w, h) {
    const fit = Math.min(w / image.naturalWidth, h / image.naturalHeight);
    const iw = image.naturalWidth * fit, ih = image.naturalHeight * fit;
    pad.drawImage(image, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
  }

  // The arrays go back and forth between the page and its worker, one question at a time or several.
  let arrays = {}, textures = [];
  const waiting = [];
  function ask(element, kind, what, pixels) {
    worker.postMessage({ kind, rows: most, wide, day: isLight(), floor: element.dataset.floor === "true", ...what, pixels, ...arrays },
      [pixels, arrays.goals?.buffer, arrays.tints?.buffer].filter(Boolean));
    arrays = {};
    return new Promise((done) => { waiting.push(done); });
  }
  worker.addEventListener("message", ({ data }) => waiting.shift()(data));
  worker.addEventListener("error", giveUp);

  /** Puts what the worker worked out on the graphics card. */
  function keep({ goals, tints, rows: many }, look) {
    arrays = { goals, tints };
    const made = textures.pop() ?? { goals: texture(gl.RGBA32F, gl.FLOAT, null), tints: texture(gl.RGBA8, gl.UNSIGNED_BYTE, null) };
    gl.bindTexture(gl.TEXTURE_2D, made.goals);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SIDE, many, gl.RGBA, gl.FLOAT, goals);
    gl.bindTexture(gl.TEXTURE_2D, made.tints);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SIDE, many, gl.RGBA, gl.UNSIGNED_BYTE, tints);
    return { ...made, ...look };
  }
  const drop = (made) => { if (made) textures.push({ goals: made.goals, tints: made.tints }); };

  function clearPad(box) {
    const scale = Math.min(2, 1200 / Math.max(box.width, box.height));
    pad.canvas.width = Math.max(1, Math.round(box.width * scale));
    pad.canvas.height = Math.max(1, Math.round(box.height * scale));
    return scale;
  }

  /** Works a shape out: its own, or what visits its place. Answers nothing when `wanted` says it is no longer that. */
  async function make({ element }, special, wanted) {
    const kind = element.dataset.field;
    let box = element.getBoundingClientRect();
    if (!box.width || !box.height) return null;
    // What visits the shape's place may use the whole room around it.
    if (special) box = { width: Math.min(across * 0.84, tall * 1.9), height: tall * 0.62 };
    const ink = isLight() ? [9, 9, 11] : [250, 250, 250];
    const own = ["picture", "logos"].includes(kind);
    // Words glow where points pile up. Logos and pictures keep their own colours.
    const look = { size: [0, 0], thick: 0.16, dot: kind === "picture" ? 1.55 : 1, cover: own ? 1 : 0.55 };
    let options = { ink }, answer;
    if (special?.kind === "camera" && camera) {
      const scale = clearPad(box);
      const shape = camera.videoWidth / camera.videoHeight || 4 / 3;
      const h = Math.min(pad.canvas.height, pad.canvas.width / shape), w = h * shape;
      pad.fillStyle = "#fff";
      pad.fillRect((pad.canvas.width - w) / 2, (pad.canvas.height - h) / 2, w, h);
      Object.assign(look, { size: [w * unit() / scale, h * unit() / scale], dot: 1.55, cover: 1 });
      options = { ink, deep: 0.0001, thick: 0.004 };
    } else if (special?.kind === "wheel") {
      answer = ask(element, "wheel", { size: Math.min(box.height * 1.05, box.width) * unit() * 0.5 });
    } else if (special?.kind === "bars") {
      answer = ask(element, "bars", { w: box.width * unit(), h: box.height * unit() * 1.1 });
    } else if (special?.words) {
      drawWords(special.words, box, clearPad(box));
      if (special.color) options = { ink: hex(special.color) };
    } else if (kind === "text") {
      drawElement(element, box, clearPad(box));
    } else {
      let urls = element.dataset.pictures.split(" ");
      if (kind === "picture") {
        // One at a time, with the next on its way.
        const side = Number(element.dataset.side ?? 0);
        picture(urls[(side + 1) % urls.length]).catch(() => {});
        urls = [urls[side % urls.length]];
      }
      const images = await Promise.all(urls.map(picture)).catch(() => []);
      if (!images.length || !wanted()) return null;
      const scale = clearPad(box);
      pad.scale(scale, scale);
      if (kind === "logos") {
        const cols = box.width > box.height * 2 ? images.length : 2;
        const lots = Math.ceil(images.length / cols), cw = box.width / cols, ch = box.height / lots;
        images.forEach((image, i) => {
          const gap = Math.min(cw, ch) * 0.13;
          drawInside(image, box, (i % cols) * cw + gap, Math.floor(i / cols) * ch + gap, cw - gap * 2, ch - gap * 2);
        });
        options = { thick: 0.22, lift: !isLight() };
      } else {
        drawInside(images[0], box, 0, 0, box.width, box.height);
        options = kind === "mark" ? { thick: 0.3, ink } : { deep: 0.2, thick: 0.01 };
      }
    }
    if (!answer) {
      const { width, height } = pad.canvas;
      const { thick = 0.16, deep = 0 } = options;
      look.thick = deep ? 0 : thick;
      answer = ask(element, "plot", { width, height, unit: unit() * box.width / width, ...options, thick, deep }, pad.getImageData(0, 0, width, height).data.buffer);
    }
    const data = await answer;
    if (!over && !gl.isContextLost() && wanted()) return keep(data, look);
    arrays = { goals: data.goals, tints: data.tints };
    return null;
  }

  /** A shape as the page has it. `restart` lets the particles loose before they form it. */
  async function form(shape, restart = false) {
    const asked = shape.asked += 1;
    shape.fresh = true;
    const made = await make(shape, null, () => asked === shape.asked);
    if (!made) return;
    if (!shape.plain && (shape === from || shape === to)) restart = true;
    drop(shape.plain);
    shape.plain = made;
    if (restart) since = 0;
    root.dataset.live = "";
    run();
  }

  /** What is held in the place of the active shape, or the shape itself again. */
  async function hold(what) {
    const shape = active;
    turn = 0;
    turning = null;
    if (!shape) return;
    const holds = shape.holds += 1;
    const made = what && await make(shape, what, () => holds === shape.holds);
    if (what ? !made : !shape.held) return;
    drop(shape.held);
    shape.held = made;
    since = 0;
    run();
  }
  function release(shape) {
    shape.holds += 1;
    drop(shape.held);
    shape.held = null;
  }

  // The shapes are worked out one by one while the page has nothing else to do, the nearest first.
  let preparing = false;
  async function prepare() {
    if (preparing) return;
    preparing = true;
    const far = (shape) => (shape === active ? -1 : Math.abs(shape.middle - scrolled - tall / 2));
    for (;;) {
      const next = row.filter(({ fresh }) => !fresh).sort((a, b) => far(a) - far(b))[0];
      if (!next || over) break;
      if (next !== from && next !== to) {
        if (performance.now() - scrollAt < 250) { await wait(120); continue; }
        await new Promise((idle) => { (globalThis.requestIdleCallback ?? setTimeout)(idle); });
      }
      await form(next).catch(() => {});
    }
    preparing = false;
  }
  /** The window, the letters or the colours are others: everything is worked out again, and stays until it is. */
  function renew() {
    for (const shape of shapes) shape.fresh = false;
    prepare();
  }

  // ---- the loop ----

  // Where the shapes are on the page. Asking the browser on every frame makes it lay the page out again each time.
  let scrolled = 0, row = [], sections = [];
  function measure() {
    scrolled = scrollY;
    row = shapes.filter((shape) => {
      const { left, top, width, height } = shape.element.getBoundingClientRect();
      Object.assign(shape, { center: left + width / 2, middle: top + height / 2 + scrolled, width, height });
      return width && height;
    }).sort((a, b) => a.middle - b.middle);
    sections = row.map(({ element }) => {
      const { top, bottom } = (element.closest("section") ?? root).getBoundingClientRect();
      return [top + scrolled, bottom + scrolled];
    });
  }
  /** The middle of a shape, in the particles' own measure: 2 is the window's height, 0 its middle. */
  const at = ({ center, middle }) => [(center - across / 2) * unit(), (tall / 2 - middle + scrolled) * unit()];

  /** Finds the two shapes the window is between. Returns whether any of the canvas can be seen. */
  function choose(dt) {
    if (!row.length) return false;
    const [a, b, part] = between(row.map(({ middle }) => middle), scrolled + tall / 2, tall);
    if (row[a] !== from || row[b] !== to) {
      [from, to] = [row[a], row[b]];
      lean = 0;
      for (const shape of shapes) if (shape.held && shape !== from && shape !== to) release(shape);
    }
    // Left halfway, the particles finish the flight on their own.
    const rested = still.matches || performance.now() - scrollAt > 160;
    lean += ((rested ? Math.round(part) - part : 0) - lean) * (still.matches ? 1 : 1 - Math.exp(-dt * 7));
    mixed = Math.min(1, Math.max(0, part + lean));
    const best = mixed < 0.5 ? from : to;
    if (active && Math.min(mixed, 1 - mixed) > 0.02) active.element.dispatchEvent(new Event("field:leave"));
    if (best !== active) {
      active?.element.removeAttribute("data-held");
      active = best;
      turn = 0;
      turning = null;
      active.element.setAttribute("data-held", "");
      if (active.held) hold(null);
      prepare();
    }
    return sections.some(([top, bottom]) => bottom > scrolled - lead && top < scrolled + tall + lead);
  }

  function resize() {
    across = canvas.clientWidth || innerWidth;
    tall = (canvas.clientHeight || innerHeight * TALLER) / TALLER;
    wide = across / tall;
    lead = tall * (TALLER - 1) / 2;
    anchor = NaN;
    sharpen();
    measure();
  }

  // A computer that can't keep up gets a softer picture and fewer points, until it can. If that brings nothing the
  // screen itself is slow (a phone saving battery draws 30 times a second), and everything is given back.
  const EASE = [[1, 1], [0.75, 0.5], [0.5, 0.25]];
  let ease = 0, first = 0, done = false, took = [];
  function sharpen() {
    ratio = Math.max(1, Math.min(devicePixelRatio || 1, 2) * EASE[ease][0]);
    rows = most * EASE[ease][1];
    canvas.width = Math.round(across * ratio);
    canvas.height = Math.round(tall * TALLER * ratio);
  }
  function keepUp(ms) {
    if (done || took.push(ms) < 60) return;
    // The middle one: a pause while the page loads something says nothing about the drawing.
    const usual = took.sort((a, b) => a - b)[30];
    took = [];
    if (usual < 18.5) return;
    first ||= usual;
    if (ease < EASE.length - 1) ease += 1;
    else {
      done = true;
      if (usual < first * 0.9) return;
      ease = 0;
    }
    sharpen();
  }

  /** What both programs know of the two shapes. */
  function both(of, first, second) {
    const place = [...at(from), ...at(to)];
    [first.goals, second.goals, cameraTexture].forEach((one, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, one); });
    ["uGoal", "uNext", "uCamera"].forEach((name, i) => gl.uniform1i(of.at(name), i));
    gl.uniform4f(of.at("uSeen"), ...first.size, ...second.size);
    gl.uniform4f(of.at("uPlace"), ...place);
    gl.uniform1f(of.at("uMix"), mixed);
    return place;
  }

  function step(dt, first, second) {
    const old = state[flip], now = state[flip ^= 1];
    gl.useProgram(move.made);
    gl.bindFramebuffer(gl.FRAMEBUFFER, now.buffer);
    gl.viewport(0, 0, SIDE, rows);
    gl.disable(gl.BLEND);
    const place = both(move, first, second);
    [old.pos, old.vel].forEach((one, i) => { gl.activeTexture(gl.TEXTURE3 + i); gl.bindTexture(gl.TEXTURE_2D, one); });
    gl.uniform1i(move.at("uPos"), 3);
    gl.uniform1i(move.at("uVel"), 4);
    placed ??= { place, mixed };
    gl.uniform4f(move.at("uPlaced"), ...placed.place);
    gl.uniform1f(move.at("uMixed"), placed.mixed);
    placed = { place, mixed };
    gl.uniform1i(move.at("uStill"), still.matches ? 1 : 0);
    gl.uniform1f(move.at("uTime"), clock);
    gl.uniform1f(move.at("uStep"), dt);
    gl.uniform1f(move.at("uSince"), since);
    gl.uniform1f(move.at("uTurn"), turn);
    gl.uniform2f(move.at("uFloor"), from.element.dataset.floor === "true" ? 1 : 0, to.element.dataset.floor === "true" ? 1 : 0);
    gl.uniform1f(move.at("uEmit"), emit);
    gl.uniform4fv(move.at("uSource"), source);
    gl.uniform4f(move.at("uPointer"), pointer.x, pointer.y, 0.16, pointer.force);
    gl.uniform4fv(move.at("uShock[0]"), Array.from({ length: 4 }, (_, i) => shocks[i] ?? [0, 0, 0, 0]).flat());
    gl.uniform1fv(move.at("uBars[0]"), bars);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function paint(first, second) {
    const day = isLight();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    if (day) gl.clearColor(1, 1, 1, 1); else gl.clearColor(9 / 255, 9 / 255, 11 / 255, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(show.made);
    both(show, first, second);
    [state[flip].pos, first.tints, second.tints].forEach((one, i) => { gl.activeTexture(gl.TEXTURE3 + i); gl.bindTexture(gl.TEXTURE_2D, one); });
    ["uPos", "uTint", "uTintNext"].forEach((name, i) => gl.uniform1i(show.at(name), i + 3));
    gl.uniform3f(show.at("uView"), wide, TALLER, 2 * (scrolled - anchor - lead) / (tall * TALLER));
    gl.uniform2fv(show.at("uTilt"), tilt);
    const blend = (name) => first[name] + (second[name] - first[name]) * mixed;
    gl.uniform1f(show.at("uDot"), ratio * 1.25 * Math.min(1.8, Math.sqrt(SIDE / rows)) * blend("dot") * Math.max(1, tall / 1000));
    gl.uniform1f(show.at("uBlur"), ratio * 9);
    gl.uniform1f(show.at("uWall"), day ? 0.8 : 0.85);
    gl.uniform1f(show.at("uCover"), day ? 1 : blend("cover"));
    gl.uniform3fv(show.at("uHot"), hot);
    gl.uniform1f(show.at("uTime"), clock);
    gl.uniform2f(show.at("uThick"), first.thick, second.thick);
    gl.uniform4f(show.at("uPointer"), pointer.x, pointer.y, 0, pointer.force);
    gl.drawArrays(gl.POINTS, 0, rows * SIDE);
  }

  /** Moves the canvas along when the window comes near its end, and then ahead of the way it goes. */
  function follow() {
    const by = scrolled - before, room = by < 0 ? scrolled - anchor : anchor + lead * 2 - scrolled;
    before = scrolled;
    if (room >= Math.min(lead * 1.6, Math.max(lead * 0.4, Math.abs(by) * 1.5)) && room <= lead * 2) return;
    // Whole dots of the screen, or the picture would be blurred.
    const at = scrolled - lead * (by ? 1 - Math.sign(by) * 0.8 : 1);
    anchor = Math.round(at * devicePixelRatio) / devicePixelRatio;
    canvas.style.transform = `translate3d(0, ${anchor}px, 0)`;
  }

  /** Moves the particles and draws them, in the same frame of the browser as the canvas they are on. */
  function draw(dt) {
    let [first, second] = [from, to].map(({ held, plain }) => held ?? plain);
    first ??= second;
    second ??= first;
    if (!first) return false;
    follow();
    step(dt, first, second);
    paint(first, second);
    return true;
  }

  function tick(now) {
    frame = 0;
    const passed = last ? now - last : 16;
    const dt = Math.min(passed / 1000, 1 / 30);
    if (!choose(dt)) { last = 0; return; }
    if (last) keepUp(passed);
    last = now;

    clock += dt;
    since += dt;
    pointer.force += (pointer.wanted - pointer.force) * Math.min(1, dt * 6);
    tilt[0] += ((pointer.wanted ? pointer.x / wide : 0) * 0.16 + Math.sin(clock * 0.45) * 0.09 - tilt[0]) * Math.min(1, dt * 3);
    tilt[1] += ((pointer.wanted ? -pointer.y : 0) * 0.1 + Math.cos(clock * 0.37) * 0.05 - tilt[1]) * Math.min(1, dt * 3);
    if (turning) {
      const part = Math.min(1, (clock - turning.start) / turning.life);
      turn = turning.to * (1 - (1 - part) ** 3);
    }
    if (levels) levels(bars);
    if (camera?.readyState >= 2) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, cameraTexture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, camera);
    }
    // Until the first shape is worked out there is nothing to draw; it starts this again.
    if (!draw(dt)) { last = 0; return; }
    emit = 0;
    if (prove()) run();
  }

  /** Looks once, when the first shape has landed, whether it is there: a driver may take it all and draw nothing. */
  function prove() {
    if (proven || since < 1.4 || mixed % 1) return true;
    const x = active.center * ratio, y = canvas.height - (active.middle - anchor) * ratio;
    const w = Math.round(Math.min(active.width, 400) * ratio), h = Math.round(Math.min(active.height, 200) * ratio);
    if (x < w / 2 || y < h / 2 || x + w / 2 > canvas.width || y + h / 2 > canvas.height) return true;
    proven = true;
    const seen = new Uint8Array(w * h * 4);
    gl.readPixels(Math.round(x - w / 2), Math.round(y - h / 2), w, h, gl.RGBA, gl.UNSIGNED_BYTE, seen);
    const day = isLight();
    let points = 0;
    for (let i = 0; i < seen.length; i += 4) if (day ? seen[i] < 160 : seen[i] > 100) points += 1;
    if (points > w * h / 200 || gl.isContextLost()) return true;
    giveUp();
    return false;
  }

  /** This device can't: the page shows its own words and pictures instead. */
  function giveUp() {
    if (over) return;
    over = true;
    cancelAnimationFrame(frame);
    frame = -1;
    worker.terminate();
    canvas.hidden = true;
    delete root.dataset.live;
    dispatchEvent(new Event("field:gone"));
  }

  function run() {
    frame ||= requestAnimationFrame(still.matches ? () => {
      frame = 0;
      // Every particle is put in its place and drawn once.
      since = 3;
      if (choose(0) && draw(0)) prove();
    } : tick);
  }

  try { setup(); } catch { giveUp(); return null; }
  resize();

  let settle = 0;
  addEventListener("resize", () => {
    // A phone's address bar comes and goes while scrolling; the canvas is as tall as the window ever gets.
    const was = [across, tall];
    if (canvas.clientWidth === across && canvas.clientHeight / TALLER === tall) return;
    resize();
    placed = null;
    clearTimeout(settle);
    if (was[0] !== across || was[1] !== tall) settle = setTimeout(renew, 120);
    run();
  });
  addEventListener("scroll", () => { scrolled = scrollY; scrollAt = performance.now(); run(); }, { passive: true });
  addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch") return;
    pointer.x = (event.clientX - across / 2) * unit();
    pointer.y = (tall / 2 - event.clientY) * unit();
    pointer.wanted = 1;
  }, { passive: true });
  document.addEventListener("pointerleave", () => { pointer.wanted = 0; });
  light.addEventListener("change", renew);
  new MutationObserver(renew).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
  // The graphics driver can restart (sleep, an update): the field is built again and carries on.
  canvas.addEventListener("webglcontextlost", (event) => { event.preventDefault(); cancelAnimationFrame(frame); frame = -1; });
  canvas.addEventListener("webglcontextrestored", () => {
    if (over) return;
    try { setup(); } catch { return giveUp(); }
    frame = 0;
    renew();
  });
  // Anything that grows or shrinks moves what is below it.
  new ResizeObserver(() => { measure(); run(); }).observe(document.body);
  document.fonts.ready.then(() => { measure(); run(); renew(); });

  const api = {
    /** Holds something else for a while: { words, color }, { kind: "wheel" } or { kind: "bars" }. */
    hold,
    /** A wave from a point of the window, in pixels. */
    shock(x = across / 2, y = tall / 2, force = 1) {
      shocks = [[(x - across / 2) * unit(), (tall / 2 - y) * unit(), clock, force], ...shocks].slice(0, 4);
    },
    color(value) { hot = hex(value).map((part) => part / 255); },
    /** Sends part of the particles in from the side, as a crowd. */
    rush(part, side = 1) { source = [side * (wide + 0.9), 0, 0.1, 1.5]; emit = part; },
    spin(turns, seconds) { turning = { start: clock, life: seconds, to: turns * Math.PI * 2 }; },
    listen(read) { levels = read; },
    /** A <video> of the visitor's own camera. It is read here, on their graphics card, and goes nowhere. */
    look(video) { camera = video; },
    refresh: () => form(active, true),
    get shape() { return active?.element; },
    get still() { return still.matches; },
    wait,
  };
  return api;
}
