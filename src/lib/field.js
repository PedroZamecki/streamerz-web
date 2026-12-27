// The particle field behind the page. Every point lives on the GPU: two textures hold where it is and how fast it
// goes, a fragment shader moves them all, and the page only says where each one should end up (field-worker.js).
// The numbers are kept as the bits of floats in whole-number textures, which every WebGL2 device can draw into;
// float textures need an extension that iPhones don't always have.
// An element with [data-field] is a shape: its own text or logos. The particles stay with the page: they belong to a
// shape's place on it and the canvas scrolls with it. Between two shapes nothing flies: each point goes out where it is
// and comes back in the next one (field-scroll.js), so the words are still while they are read.
// The one called "scene" is whatever chat asks for: play() has the points fly into it (field-models.js).
// Nothing runs while no shape is on screen, and with reduced motion each shape is drawn once.

import { between } from "./field-scroll.js";
import { AXLES, BARS, SIDE } from "./field-size.js";

const FAR = 2.7;
// How much of the window's height the canvas is taller than it, as in Field.astro.
const TALLER = 1.25;

// How far a particle is between two shapes: gone at half the way. They leave one after the other, not as a block.
const PART = `
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float part(vec2 at, float mixed) { return clamp(mixed * 1.6 - hash(at.yx + 3.) * .6, 0., 1.); }`;

const QUAD = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0., 1.); }`;

const MOVE = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;
uniform usampler2D uPos, uVel;
uniform sampler2D uGoal, uNext;
uniform float uTime, uStep, uSince, uMix, uMixed, uAct;
uniform vec3 uReach;
uniform vec4 uPlace, uPlaced, uPointer;
uniform bool uStill;
layout(location = 0) out uvec4 oPos;
layout(location = 1) out uvec4 oVel;

${PART}
float square(float a) { return a * a; }
vec3 flow(vec3 p, float t) {
  vec3 a = vec3(sin(p.z * 2.3 + t) + cos(p.y * 1.9 - t), sin(p.x * 2.1 - t) + cos(p.z * 2.6 + t), sin(p.y * 2.4 + t) + cos(p.x * 1.7 - t));
  p = p * 2.7 + a * .6;
  return a + .5 * vec3(sin(p.z + t) + cos(p.y), sin(p.x) + cos(p.z - t), sin(p.y) + cos(p.x + t));
}

void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec4 pos = uintBitsToFloat(texelFetch(uPos, at, 0)), vel = uintBitsToFloat(texelFetch(uVel, at, 0));
  float seed = hash(gl_FragCoord.xy), t = part(gl_FragCoord.xy, uMix);
  bool second = t > .5, was = part(gl_FragCoord.xy, uMixed) > .5;
  vec4 goal = second ? texelFetch(uNext, at, 0) : texelFetch(uGoal, at, 0);
  bool wall = goal.w < .5;
  vec3 aim = goal.xyz;

  if (wall) {
    // What arrives in the scene goes through the lights behind it as a ring.
    float ring = length(aim.xy - uReach.yz) - (uAct - .7) * 1.7;
    aim.z += .4 * exp(-ring * ring * 16. - max(0., uAct - .7) * .9) * step(.7, uAct);
    aim.z += .02 * sin(aim.x * 3. + uTime * .7) * cos(aim.y * 2. - uTime * .5);
  } else {
    // The page moved, or the shape did: the particle was carried along.
    vec2 place = second ? uPlace.zw : uPlace.xy;
    pos.xy += place - (was ? uPlaced.zw : uPlaced.xy);
    aim.xy += place;
    // People run in from the left, a train from the right.
    int kind = int(goal.w);
    if (kind == 2) aim.x -= uReach.x * square(1. - clamp((uAct - .4 - fract(goal.w) * 1.5) / 1.3, 0., 1.));
    if (kind >= 7 && kind < 11) aim.x += uReach.x * square(1. - clamp((uAct - .4) / 2.6, 0., 1.));
    aim += flow(aim * 1.4, uTime * .35) * (.0022 + .02 * t * (1. - t));
  }

  // Unseen, it takes its place in the other shape at once.
  if (uStill || (!wall && second != was)) {
    oPos = floatBitsToUint(vec4(aim, 0.));
    oVel = uvec4(0u);
    return;
  }

  float ready = clamp(((wall ? uSince : min(uSince, uAct)) - seed * .35) / .5, 0., 1.);
  ready *= ready;
  float pull = mix(3., wall ? 46. : 78., ready), drag = mix(2.2, wall ? 9. : 13.5, ready);
  vec3 force = (aim - pos.xyz) * pull;
  if (ready < 1.) force += flow(pos.xyz * 1.3, uTime * .5) * 1.9 * (1. - ready);

  vec2 away = pos.xy - uPointer.xy;
  float near = exp(-dot(away, away) / (uPointer.z * uPointer.z)) * uPointer.w;
  force.xy += normalize(away + 1e-4) * near * 26.;
  force.z += near * (wall ? -14. : 34. * (seed - .3));

  vel.xyz = (vel.xyz + force * uStep) * exp(-drag * uStep);
  pos.xyz += vel.xyz * uStep;

  oPos = floatBitsToUint(vec4(pos.xyz, 0.));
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
uniform float uDot, uBlur, uWall, uTime, uMix, uAct, uTurn, uBeat, uSize;
uniform vec4 uPointer, uPlace, uLean, uGlow;
uniform vec2 uSeen, uSpot;
uniform vec3 uAxles[${AXLES.length}];
uniform float uBars[${BARS}];
out vec4 vTint;
out float vSize;
${PART}
vec2 spun(vec2 p, float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c) * p; }
/** Where a point of a scene is by now, from its own place, and how much of it can be seen. */
vec4 moved(vec4 goal) {
  int kind = int(goal.w);
  float f = fract(goal.w), one = hash(vec2(f * 91., 3.)), two = hash(vec2(7., f * 57.));
  vec3 p = goal.xyz;
  float seen = 1.;
  if (kind == 2) p.y += abs(sin(uTime * (5. + f * 2.) + f * 60.)) * (.035 + .045 * sin(uTime * .8 + f * 23.)) * uSize;
  else if (kind == 3) p.z *= uBars[int(f * ${BARS}.)];
  else if (kind == 4) p.xy = spun(p.xy, uTurn);
  else if (kind == 5) {
    float down = fract(one + uTime * (.07 + two * .05)), out_ = smoothstep(.9, 2.6, uAct - one * .8);
    p.yz = spun(p.yz, uTime * (1. + two) + one * 30.);
    p.xy = spun(p.xy, sin(uTime + one * 20.) * 1.2);
    vec3 way = vec3((two * 2. - 1.) * 2.1 + sin(uTime * 1.1 + one * 40.) * .14, 1.3 - down * 2.7, (one - .4) * 1.1) * uSize;
    p += mix(vec3(0., .12, 0.) * uSize, way, out_);
    seen = out_ * smoothstep(0., .08, down) * smoothstep(1., .9, down);
  } else if (kind == 6) p *= 1. + uBeat * .11;
  else if (kind == 7) {
    vec3 axle = uAxles[clamp(int(f * ${AXLES.length}.), 0, ${AXLES.length - 1})];
    vec2 hub = axle.xy * uSize;
    p.xy = hub + spun(p.xy - hub, uTurn * axle.z);
  }
  else if (kind == 8) p.xy += vec2(cos(uTurn), sin(uTurn)) * .12 * uSize;
  else if (kind == 9) {
    float up = fract(f + uTime * .3);
    p = p * (.4 + up * 2.4) + vec3(-1.02 + up * up * 1.5, .62 + sqrt(up) * .62 + sin(up * 9. + f * 20.) * .03, sin(f * 40.) * up * .2) * uSize;
    seen = (1. - up) * smoothstep(0., .05, up) * smoothstep(1.2, 2.4, uAct);
  } else if (kind == 10) {
    float car = floor(f * 8.);
    float phase = uTurn * 1.6 - car * 1.25;
    p.y += (sin(phase) * .018 + abs(sin(phase * .5)) * .012) * uSize;
    p.x += cos(phase) * .006 * uSize;
  }
  else if (kind == 11) p.x += mod(uTurn * .235, .26) * uSize;
  else if (kind == 12) p.z += (dot(texture(uCamera, .5 - p.xy / uSeen).rgb, vec3(.3, .59, .11)) - .45) * .55;
  return vec4(p, seen);
}
void main() {
  ivec2 at = ivec2(gl_VertexID % ${SIDE}, gl_VertexID / ${SIDE});
  vec4 pos = uintBitsToFloat(texelFetch(uPos, at, 0));
  float t = part(vec2(at) + .5, uMix);
  bool second = t > .5;
  vec4 goal = second ? texelFetch(uNext, at, 0) : texelFetch(uGoal, at, 0);
  vec4 tint = second ? texelFetch(uTintNext, at, 0) : texelFetch(uTint, at, 0);
  bool wall = goal.w < .5;
  float thick = second ? uThick.y : uThick.x;
  // A shape leans around its own middle, so it stays where the page has it.
  vec2 middle = wall ? vec2(0) : second ? uPlace.zw : uPlace.xy;
  vec3 p = pos.xyz;
  p.xy -= middle;
  float seen = 1.;
  if (goal.w >= 2.) {
    vec4 now = moved(goal);
    p += now.xyz - goal.xyz;
    seen = now.w;
    if (goal.w >= 12.) tint.rgb = texture(uCamera, .5 - goal.xy / uSeen).rgb;
  }
  vec2 tilt = uTilt + (wall ? vec2(0) : second ? uLean.zw : uLean.xy);
  p.xz = spun(p.xz, tilt.x);
  p.yz = spun(p.yz, tilt.y);
  p.xy += middle;
  float depth = ${FAR.toFixed(1)} - p.z;
  float zoom = ${FAR.toFixed(1)} / max(depth, .05);
  gl_Position = vec4(p.x * zoom / uView.x, p.y * zoom / uView.y - uView.z, 0., 1.);
  float size = uDot * zoom * (wall ? .8 : thick > 0. ? 1. : 1.55);
  float soft = min(size + max(0., abs(p.z) - .05) * uBlur * zoom * (wall || thick > 0. ? 1. : .06), uDot * 7.5);
  vSize = max(soft, 1.);
  gl_PointSize = depth < .3 ? 0. : vSize;
  // Light falls from above and a glint crosses now and then; the back of a shape is in its own shadow.
  float lit = 1.;
  if (!wall && thick > 0.) {
    float front = clamp(goal.z / thick + 1., 0., 1.);
    float across = sin(p.x * .9 + p.y * .7 - uTime * .55);
    float glint = exp(-across * across * 9.);
    vec2 away = pos.xy - uPointer.xy;
    lit = mix(.12, .8, front * front) + .34 * glint * front + .5 * exp(-dot(away, away) * 6.) * uPointer.w;
  }
  if (wall) {
    // The scene shines on the wall behind it, and the ring that went through it glows.
    vec2 off = pos.xy - uSpot;
    float near = uGlow.a * exp(-dot(off, off) * .55), ring = clamp((pos.z - goal.z) * 5., 0., 1.);
    tint.rgb = mix(tint.rgb, uGlow.rgb, clamp(near + ring, 0., 1.));
    lit = 1. + near * 2.6 + ring * 2.5;
  }
  float light = seen * lit * tint.a * min(1., size / soft * sqrt(size / soft)) * min(1., size) * (wall ? uWall * smoothstep(-3.6, -1., p.z) : smoothstep(0., .5, abs(t - .5)));
  vTint = vec4(tint.rgb, min(1., light));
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

/** Starts the field on a canvas. Answers whether this browser can run it. */
export function startField(canvas) {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, powerPreference: "high-performance" });
  if (!gl || typeof Worker !== "function") return false;

  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const light = matchMedia("(prefers-color-scheme: light)");
  const root = document.documentElement;
  const shapes = [...document.querySelectorAll("[data-field]")].map((element) => ({ element, plain: null, asked: 0, fresh: false, scene: element.dataset.field === "scene" ? { model: "crowd" } : null }));
  const worker = new Worker(new URL("./field-worker.js", import.meta.url), { type: "module" });
  const pad = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const pictures = new Map();

  let move, show, state;
  const compact = innerWidth < 700 || matchMedia("(pointer: coarse)").matches;
  const most = compact ? SIDE / 8 : SIDE;
  const total = most * SIDE;
  let rows = most;
  let across = 1, wide = 1, tall = 1, ratio = 1, lead = 0, anchor = NaN, before = 0;
  let active = null, since = compact ? 0.55 : 0, clock = 0, last = 0, frame = 0, flip = 0, proven = false, over = false;
  // The two shapes the window is between, how far along, and where that was when the particles were last moved.
  let from = null, to = null, mixed = 0, lean = 0, scrollAt = -1e3, pointerAt = -1e3, placed = null;
  let tilt = [0, 0];
  // The scene chat asked for: how long it has been on, how far it has turned, its beat and what the bars show.
  let act = 99, turn = 0, beat = 0, cameraTexture;
  const bars = new Float32Array(BARS).fill(0.1), glow = [0, 0, 0, 0], stage = shapes.find(({ element }) => element.dataset.field === "scene");
  const pointer = { x: 9, y: 9, force: 0, wanted: 0 };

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
      start[at] = Math.cos(angle) * far * (compact ? 0.9 : 1.6);
      start[at + 1] = Math.sin(angle) * far * (compact ? 0.65 : 1);
      start[at + 2] = (Math.random() - 0.5) * (compact ? 0.5 : 1.4);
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
    gl.bindVertexArray(gl.createVertexArray());
    textures = [];
    placed = null;
    for (const shape of shapes) { shape.plain = null; shape.fresh = false; }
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

  function picture(url) {
    if (!pictures.has(url)) {
      const image = new Image();
      image.src = url;
      pictures.set(url, image.decode().then(() => image));
    }
    return pictures.get(url);
  }

  /** As large as they fit, on as many lines as that takes. */
  function drawWords(words, box) {
    const { fontFamily } = getComputedStyle(document.body), fits = (size) => {
      pad.font = `800 ${size}px ${fontFamily}`;
      pad.letterSpacing = `${-size * 0.05}px`;
      const rows = [""];
      for (const word of words.split(/\s+/)) {
        const longer = `${rows.at(-1)} ${word}`.trim();
        if (rows.at(-1) && pad.measureText(longer).width > box.width * 0.96) rows.push(word);
        else rows[rows.length - 1] = longer;
      }
      return rows.length * size * 0.94 < box.height && rows.every((row) => pad.measureText(row).width <= box.width * 0.96) && rows;
    };
    let size = box.height * 0.8, rows = null;
    while (!(rows = fits(size)) && size > 12) size *= 0.92;
    pad.fillStyle = "#fff";
    pad.textAlign = "center";
    pad.textBaseline = "middle";
    (rows || [words]).forEach((row, i, all) => pad.fillText(row, box.width / 2, box.height / 2 + (i - (all.length - 1) / 2) * size * 0.94));
  }

  function drawInside(image, x, y, w, h) {
    const fit = Math.min(w / image.naturalWidth, h / image.naturalHeight);
    const iw = image.naturalWidth * fit, ih = image.naturalHeight * fit;
    pad.drawImage(image, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
  }

  // The arrays go back and forth between the page and its worker, one question at a time or several.
  let arrays = {}, textures = [];
  const waiting = [];
  function ask(what, pixels) {
    worker.postMessage({ rows: most, wide, day: isLight(), ...what, pixels, ...arrays },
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
    const cap = compact ? 640 : 1200;
    const scale = Math.min(compact ? 1.5 : 2, cap / Math.max(box.width, box.height));
    pad.canvas.width = Math.max(1, Math.round(box.width * scale));
    pad.canvas.height = Math.max(1, Math.round(box.height * scale));
    return scale;
  }

  /** What a scene is made of, as places for the points. */
  async function makeScene({ words, wheel, model, video }, box, wanted) {
    const size = Math.min(box.height, box.width / 1.1) / 2 * unit();
    let data, look = { thick: 0, cover: 1, size, seen: [1, 1] };
    if (words || wheel) {
      const scale = clearPad(box);
      pad.scale(scale, scale);
      if (words) drawWords(words, box);
      else wheel(pad, box);
      const { width, height } = pad.canvas;
      look = { ...look, thick: words ? 0.16 : 0.1, cover: words ? 0.55 : 1 };
      data = await ask({ width, height, unit: unit() * box.width / width, thick: look.thick, wheel: words ? 0 : Math.min(width, height) * 0.449, ink: words && (isLight() ? [9, 9, 11] : [250, 250, 250]) },
        pad.getImageData(0, 0, width, height).data.buffer);
    } else if (video) {
      const high = size * 1.85, across = Math.min(high * video.videoWidth / video.videoHeight, box.width * unit());
      look.seen = [across, across * video.videoHeight / video.videoWidth];
      data = await ask({ camera: look.seen }, new ArrayBuffer(0));
    } else {
      data = await ask({ model, size }, new ArrayBuffer(0));
      look.lean = [data.lean.yaw, data.lean.pitch];
    }
    if (!over && !gl.isContextLost() && wanted()) return keep(data, look);
    arrays = { goals: data.goals, tints: data.tints };
    return null;
  }

  /** Works a shape out. Answers nothing when `wanted` says it is no longer that. */
  async function make({ element, scene }, wanted) {
    const kind = element.dataset.field;
    const box = element.getBoundingClientRect();
    if (!box.width || !box.height) return null;
    if (kind === "scene") return makeScene(scene, box, wanted);
    // Words glow where points pile up. Logos keep their own colours.
    const logos = kind === "logos", look = { thick: logos ? 0.22 : kind === "mark" ? 0.3 : 0.16, cover: logos ? 1 : 0.55 };
    if (kind === "text") drawElement(element, box, clearPad(box));
    else {
      const images = await Promise.all(element.dataset.pictures.split(" ").map(picture)).catch(() => []);
      if (!images.length || !wanted()) return null;
      const scale = clearPad(box);
      pad.scale(scale, scale);
      const cols = box.width > box.height * 2 ? images.length : Math.min(2, images.length);
      const lots = Math.ceil(images.length / cols), cw = box.width / cols, ch = box.height / lots;
      const gap = logos ? Math.min(cw, ch) * 0.13 : 0;
      images.forEach((image, i) => drawInside(image, (i % cols) * cw + gap, Math.floor(i / cols) * ch + gap, cw - gap * 2, ch - gap * 2));
    }
    const { width, height } = pad.canvas;
    const paint = logos ? { lift: !isLight() } : { ink: isLight() ? [9, 9, 11] : [250, 250, 250] };
    const data = await ask({ width, height, unit: unit() * box.width / width, thick: look.thick, ...paint }, pad.getImageData(0, 0, width, height).data.buffer);
    if (!over && !gl.isContextLost() && wanted()) return keep(data, look);
    arrays = { goals: data.goals, tints: data.tints };
    return null;
  }

  async function form(shape) {
    const asked = shape.asked += 1;
    shape.fresh = true;
    const made = await make(shape, () => asked === shape.asked);
    if (!made) return;
    // The first one gathers from everywhere, once.
    if (!root.hasAttribute("data-live")) since = compact ? 0.55 : 0;
    if (shape.begins) {
      shape.begins = false;
      act = turn = 0;
    }
    drop(shape.plain);
    shape.plain = made;
    root.dataset.live = "";
    run();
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
        if (performance.now() - scrollAt < 350) { await wait(160); continue; }
        await new Promise((idle) => { (globalThis.requestIdleCallback ?? setTimeout)(idle, 24); });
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
    }
    // Left halfway, the nearest one finishes on its own.
    const rested = still.matches || performance.now() - scrollAt > 160;
    lean += ((rested ? Math.round(part) - part : 0) - lean) * (still.matches ? 1 : 1 - Math.exp(-dt * 7));
    mixed = Math.min(1, Math.max(0, part + lean));
    const best = mixed < 0.5 ? from : to;
    if (best !== active) {
      active = best;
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
    const cap = compact ? 1 : 2;
    ratio = Math.max(1, Math.min(devicePixelRatio || 1, cap) * EASE[ease][0]);
    rows = Math.max(SIDE / 16, Math.round(most * EASE[ease][1]));
    canvas.width = Math.round(across * ratio);
    canvas.height = Math.round(tall * TALLER * ratio);
  }
  function keepUp(ms) {
    if (done || took.push(ms) < 16) return;
    // The middle one: a pause while the page loads something says nothing about the drawing.
    const usual = took.sort((a, b) => a - b)[8];
    took = [];
    if (usual < 20) return;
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
    [first.goals, second.goals].forEach((one, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, one); });
    ["uGoal", "uNext"].forEach((name, i) => gl.uniform1i(of.at(name), i));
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
    gl.uniform1f(move.at("uAct"), still.matches ? 9 : act);
    gl.uniform3f(move.at("uReach"), wide * 2.1, ...(stage ? at(stage) : [0, 0]));
    gl.uniform4f(move.at("uPointer"), pointer.x, pointer.y, 0.16, pointer.force);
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
    // Fewer points are drawn larger. The ones on the wall behind are dimmed for it, or a phone shows blots.
    const grown = Math.min(1.65, Math.sqrt(SIDE / rows));
    gl.uniform1f(show.at("uDot"), ratio * (compact ? 1.1 : 1.25) * grown * Math.max(1, tall / 1000));
    gl.uniform1f(show.at("uBlur"), ratio * (compact ? 4.5 : 9));
    gl.uniform1f(show.at("uWall"), (day ? 0.08 : 0.45) / (grown * grown));
    gl.uniform1f(show.at("uCover"), day ? 1 : first.cover + (second.cover - first.cover) * mixed);
    gl.uniform1f(show.at("uTime"), clock);
    gl.uniform2f(show.at("uThick"), first.thick, second.thick);
    gl.uniform4f(show.at("uPointer"), pointer.x, pointer.y, 0, pointer.force);
    const lean = [...(first.lean ?? [0, 0]), ...(second.lean ?? [0, 0])];
    gl.uniform4fv(show.at("uLean"), lean);
    const scene = stage?.plain;
    if (scene && (from === stage || to === stage)) {
      gl.uniform1f(show.at("uAct"), still.matches ? 9 : act);
      gl.uniform1f(show.at("uTurn"), turn);
      gl.uniform1f(show.at("uBeat"), beat);
      gl.uniform1f(show.at("uSize"), scene.size);
      gl.uniform2fv(show.at("uSeen"), scene.seen);
      gl.uniform3fv(show.at("uAxles"), AXLES.flatMap(([x, r]) => [x, r - 0.72, 0.235 / r]));
      gl.uniform1fv(show.at("uBars"), bars);
      gl.activeTexture(gl.TEXTURE6);
      gl.bindTexture(gl.TEXTURE_2D, cameraTexture);
      gl.uniform1i(show.at("uCamera"), 6);
      if (stage.scene.video?.readyState > 1) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, stage.scene.video);
    }
    gl.uniform2fv(show.at("uSpot"), stage ? at(stage) : [0, 0]);
    gl.uniform4fv(show.at("uGlow"), glow);
    gl.drawArrays(gl.POINTS, 0, rows * SIDE);
  }

  /** The scene goes on by itself: `each(act, bars)` is its own, and answers how far it has turned and its beat. */
  function perform(dt) {
    const on = !stage?.plain ? 0 : (from === stage ? 1 - mixed : 0) + (to === stage && to !== from ? mixed : 0);
    act += dt;
    const { each, glow: color } = stage?.scene ?? {};
    if (on) [turn = 0, beat = 0] = each?.(still.matches ? 9 : act, bars) ?? [];
    const near = still.matches ? 1 : 1 - Math.exp(-dt * 3);
    if (color) for (let i = 0; i < 3; i += 1) glow[i] += (color[i] / 255 - glow[i]) * near;
    glow[3] += (Math.min(1, on) * (color ? 0.75 + beat * 0.5 : 0) - glow[3]) * near;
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
    let [first, second] = [from.plain, to.plain];
    first ??= second;
    second ??= first;
    if (!first) return false;
    follow();
    perform(dt);
    step(dt, first, second);
    paint(first, second);
    return true;
  }

  function tick(now) {
    frame = 0;
    if (document.hidden) { last = 0; return; }
    const passed = last ? now - last : 16;
    // With nobody touching the page the points only breathe, and half the frames show that just as well.
    const calm = since > 2.2 && active !== stage && performance.now() - Math.max(scrollAt, pointerAt) > 1200;
    if (calm && last && passed < (compact ? 48 : 28)) { run(); return; }
    const dt = Math.min(passed / 1000, 1 / 20);
    if (!choose(dt)) { last = 0; return; }
    if (last && !calm) keepUp(passed);
    last = now;

    clock += dt;
    since += dt;
    pointer.force += (pointer.wanted - pointer.force) * Math.min(1, dt * 6);
    tilt[0] += ((pointer.wanted ? pointer.x / wide : 0) * 0.16 + Math.sin(clock * 0.45) * 0.09 - tilt[0]) * Math.min(1, dt * 3);
    tilt[1] += ((pointer.wanted ? -pointer.y : 0) * 0.1 + Math.cos(clock * 0.37) * 0.05 - tilt[1]) * Math.min(1, dt * 3);
    // Until the first shape is worked out there is nothing to draw; it starts this again.
    if (!draw(dt)) { last = 0; return; }
    if (prove()) run();
  }

  /** Looks once, when the first shape has landed, whether it is there: a driver may take it all and draw nothing. */
  function prove() {
    if (proven || since < 1.4 || mixed % 1 || active === stage) return true;
    const x = active.center * ratio, y = canvas.height - (active.middle - anchor) * ratio;
    const w = Math.max(16, Math.round(Math.min(active.width * ratio, 96))), h = Math.max(16, Math.round(Math.min(active.height * ratio, 48)));
    if (x < w / 2 || y < h / 2 || x + w / 2 > canvas.width || y + h / 2 > canvas.height) return true;
    proven = true;
    const seen = new Uint8Array(w * h * 4);
    gl.readPixels(Math.round(x - w / 2), Math.round(y - h / 2), w, h, gl.RGBA, gl.UNSIGNED_BYTE, seen);
    const day = isLight();
    let points = 0;
    for (let i = 0; i < seen.length; i += 4) if (day ? seen[i] < 160 : seen[i] > 100) points += 1;
    if (points > Math.max(4, w * h / 200) || gl.isContextLost()) return true;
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
    if (document.hidden || over) return;
    frame ||= requestAnimationFrame(still.matches ? () => {
      frame = 0;
      // Every particle is put in its place and drawn once.
      since = 3;
      if (choose(0) && draw(0)) prove();
    } : tick);
  }

  try { setup(); } catch { giveUp(); return false; }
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
    pointerAt = performance.now();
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
  // Anything that grows or shrinks moves what is below it, batched to once per frame.
  let measuring = 0;
  new ResizeObserver(() => {
    measuring ||= requestAnimationFrame(() => { measuring = 0; measure(); run(); });
  }).observe(document.body);
  addEventListener("visibilitychange", () => {
    if (document.hidden) { cancelAnimationFrame(frame); frame = 0; last = 0; }
    else run();
  });
  document.fonts.ready.then(() => { measure(); run(); renew(); });

  return {
    /** Shows another scene: `{model}`, `{words}`, `{wheel(pad, box)}` or `{video}`, with its `glow` and `each`. */
    play(scene) {
      if (!stage || over) return;
      Object.assign(stage, { scene, begins: true, fresh: true });
      form(stage).catch(() => {});
    },
    get over() { return over; },
  };
}
