// The particle field behind the page. Every point lives on the GPU: two textures hold where it is and how fast it
// goes, a fragment shader moves them all, and the page only says where each one should end up (field-worker.js).
// The numbers are kept as the bits of floats in whole-number textures, which every WebGL2 device can draw into;
// float textures need an extension that iPhones don't always have.
// An element with [data-field] is a shape: its own text, a picture or logos. The one nearest the middle of the
// window holds the particles, and they fly from one to the next as the page scrolls.
// Nothing runs while no shape is on screen, and with reduced motion each shape is drawn once.

import { BARS, SIDE } from "./field-size.js";

const FAR = 2.7;

const QUAD = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0., 1.); }`;

const MOVE = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;
uniform usampler2D uPos, uVel;
uniform sampler2D uGoal, uCamera;
uniform float uTime, uStep, uSince, uTurn, uEmit, uFloor;
uniform vec2 uOrigin, uSeen;
uniform vec4 uPointer, uSource, uShock[4];
uniform float uBars[${BARS}];
layout(location = 0) out uvec4 oPos;
layout(location = 1) out uvec4 oVel;

float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 flow(vec3 p, float t) {
  vec3 a = vec3(sin(p.z * 2.3 + t) + cos(p.y * 1.9 - t), sin(p.x * 2.1 - t) + cos(p.z * 2.6 + t), sin(p.y * 2.4 + t) + cos(p.x * 1.7 - t));
  p = p * 2.7 + a * .6;
  return a + .5 * vec3(sin(p.z + t) + cos(p.y), sin(p.x) + cos(p.z - t), sin(p.y) + cos(p.x + t));
}

void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec4 pos = uintBitsToFloat(texelFetch(uPos, at, 0)), vel = uintBitsToFloat(texelFetch(uVel, at, 0)), goal = texelFetch(uGoal, at, 0);
  float seed = hash(gl_FragCoord.xy), other = hash(gl_FragCoord.yx + 7.);
  vec3 aim = goal.xyz;
  bool wall = goal.w < .5;
  float heat = pos.w * exp(-uStep * 1.1);

  if (wall) {
    aim.z += .02 * sin(aim.x * 3. + uTime * .7) * cos(aim.y * 2. - uTime * .5) + uFloor * .05 * sin(aim.x * 2.4 + aim.z * 3. + uTime);
  } else {
    if (uSeen.x > 0.) aim.z += (dot(texture(uCamera, vec2(.5 - goal.x / uSeen.x, .5 - goal.y / uSeen.y)).rgb, vec3(.3, .59, .11)) - .45) * .7;
    if (goal.w > 1.5) aim.y *= uBars[clamp(int(goal.w) - 2, 0, ${BARS - 1})];
    float c = cos(uTurn), s = sin(uTurn);
    aim.xy = mat2(c, s, -s, c) * aim.xy + uOrigin;
    aim += flow(aim * 1.4, uTime * .35) * .0022;
  }

  float ready = clamp((uSince - seed * .5) / .75, 0., 1.);
  ready *= ready;
  float pull = mix(3., wall ? 46. : 78., ready), drag = mix(2.2, wall ? 9. : 13.5, ready);
  vec3 force = (aim - pos.xyz) * pull + flow(pos.xyz * 1.3, uTime * .5) * mix(1.9, 0., ready);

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
uniform sampler2D uTint, uGoal, uCamera;
uniform vec2 uView, uTilt, uSeen;
uniform float uDot, uBlur, uWall, uTime, uThick;
uniform vec4 uPointer;
uniform vec3 uHot;
out vec4 vTint;
out float vSize;
void main() {
  ivec2 at = ivec2(gl_VertexID % ${SIDE}, gl_VertexID / ${SIDE});
  vec4 pos = uintBitsToFloat(texelFetch(uPos, at, 0)), tint = texelFetch(uTint, at, 0);
  vec4 goal = texelFetch(uGoal, at, 0);
  bool wall = goal.w < .5;
  if (!wall && uSeen.x > 0.) tint.rgb = texture(uCamera, vec2(.5 - goal.x / uSeen.x, .5 - goal.y / uSeen.y)).rgb;
  vec3 p = pos.xyz;
  p.xz = mat2(cos(uTilt.x), sin(uTilt.x), -sin(uTilt.x), cos(uTilt.x)) * p.xz;
  p.yz = mat2(cos(uTilt.y), sin(uTilt.y), -sin(uTilt.y), cos(uTilt.y)) * p.yz;
  float depth = ${FAR.toFixed(1)} - p.z;
  float zoom = ${FAR.toFixed(1)} / max(depth, .05);
  gl_Position = vec4(p.x * zoom / uView.x, p.y * zoom, 0., 1.);
  float size = uDot * zoom * (wall ? .8 : 1.);
  float soft = size + max(0., abs(p.z) - .05) * uBlur * zoom;
  vSize = max(soft, 1.);
  gl_PointSize = depth < .3 ? 0. : vSize;
  // Light falls from above and a glint crosses now and then; the back of a shape is in its own shadow.
  float lit = 1.;
  if (!wall && uThick > 0.) {
    float front = clamp(goal.z / uThick + 1., 0., 1.);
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
  const shapes = [...document.querySelectorAll("[data-field]")];
  const worker = new Worker(new URL("./field-worker.js", import.meta.url), { type: "module" });
  const pad = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const pictures = new Map();

  let move, show, spare, state, goalTexture, tintTexture;
  const most = innerWidth < 700 ? SIDE / 4 : SIDE;
  const total = most * SIDE;
  let rows = most;
  let across = 1, wide = 1, tall = 1, ratio = 1;
  let settled = null, rest = 0;
  let active = null, special = null, since = 0, clock = 0, last = 0, frame = 0, flip = 0, proven = false, over = false;
  let thickness = 0;
  let turn = 0, turning = null, emit = 0, source = [2, 0, 0, 1], hot = [1, 1, 1], tilt = [0, 0];
  let shocks = [], levels = null, camera = null, cameraTexture = null, seenSize = [0, 0];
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
    goalTexture = texture(gl.RGBA32F, gl.FLOAT, null);
    tintTexture = texture(gl.RGBA8, gl.UNSIGNED_BYTE, null);
    cameraTexture = texture(gl.RGBA8, gl.UNSIGNED_BYTE, null);
    for (const key of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, key, gl.LINEAR);
    spare = gl.createVertexArray();
    gl.bindVertexArray(spare);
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

  // Asks for the places of a shape. Every question is answered, in order, but only the newest one is drawn.
  let spareArrays = {}, next = null;
  const waiting = [];
  function ask(kind, what, then, pixels) {
    const flat = active?.dataset.floor !== "true";
    next = { job, ...then };
    worker.postMessage({ job, kind, rows: most, wide, day: isLight(), floor: !flat, ...what, pixels, ...spareArrays },
      [pixels, spareArrays.goals?.buffer, spareArrays.tints?.buffer].filter(Boolean));
    spareArrays = {};
    return new Promise((done) => { waiting.push(done); });
  }

  /** The pixels of the pad, as places. */
  function plot(scale, { thick = 0.16, deep = 0, ...options }, restart, size = [0, 0]) {
    const { width, height } = pad.canvas;
    const pixels = pad.getImageData(0, 0, width, height).data.buffer;
    return ask("plot", { width, height, unit: unit() / scale, thick, deep, ...options }, { restart, size, thick: deep ? 0 : thick }, pixels);
  }

  worker.addEventListener("message", ({ data }) => {
    spareArrays = { goals: data.goals, tints: data.tints };
    waiting.shift()();
    if (over || data.job !== next?.job || gl.isContextLost()) return;
    seenSize = next.size;
    thickness = next.thick;
    gl.bindTexture(gl.TEXTURE_2D, goalTexture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SIDE, data.rows, gl.RGBA, gl.FLOAT, data.goals);
    gl.bindTexture(gl.TEXTURE_2D, tintTexture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SIDE, data.rows, gl.RGBA, gl.UNSIGNED_BYTE, data.tints);
    if (next.restart) since = 0;
    formed = true;
    root.dataset.live = "";
    settled = null;
    run();
  });
  worker.addEventListener("error", giveUp);

  function clearPad(box) {
    const scale = Math.min(2, 1200 / Math.max(box.width, box.height));
    pad.canvas.width = Math.max(1, Math.round(box.width * scale));
    pad.canvas.height = Math.max(1, Math.round(box.height * scale));
    return scale;
  }

  let job = 0, formed = false;
  async function form(restart = true) {
    if (!active) return;
    const mine = job += 1;
    const element = active, kind = element.dataset.field;
    let box = element.getBoundingClientRect();
    if (!box.width || !box.height) return;
    // What visits the shape's place may use the whole room around it.
    if (special) box = { width: Math.min(across * 0.84, tall * 1.9), height: tall * 0.62 };
    const ink = isLight() ? [9, 9, 11] : [250, 250, 250];
    let options = { ink };
    if (special?.kind === "camera" && camera) {
      const scale = clearPad(box);
      const shape = camera.videoWidth / camera.videoHeight || 4 / 3;
      const h = Math.min(pad.canvas.height, pad.canvas.width / shape), w = h * shape;
      pad.fillStyle = "#fff";
      pad.fillRect((pad.canvas.width - w) / 2, (pad.canvas.height - h) / 2, w, h);
      return plot(scale, { ink, deep: 0.0001, thick: 0.004 }, restart, [w * unit() / scale, h * unit() / scale]);
    }
    const plain = { restart, size: [0, 0], thick: 0.16 };
    if (special?.kind === "wheel") return ask("wheel", { size: Math.min(box.height * 1.05, box.width) * unit() * 0.5 }, plain);
    if (special?.kind === "bars") return ask("bars", { w: box.width * unit(), h: box.height * unit() * 1.1 }, plain);
    if (special?.words) {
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
      if (mine !== job || !images.length) return;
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
      } else if (kind === "mark") {
        drawInside(images[0], box, 0, 0, box.width, box.height);
        options = { thick: 0.3, ink };
      } else {
        drawInside(images[0], box, 0, 0, box.width, box.height);
        options = { deep: 0.2, thick: 0.01 };
      }
    }
    if (mine !== job) return;
    return plot(pad.canvas.width / box.width, options, restart);
  }

  // ---- the loop ----

  // Where the shapes are on the page. Asking the browser on every frame makes it lay the page out again each time.
  const places = new Map();
  let scrolled = 0;
  function measure() {
    scrolled = scrollY;
    for (const shape of shapes) {
      const { left, top, bottom, width, height } = shape.getBoundingClientRect();
      places.set(shape, { left, top: top + scrolled, bottom: bottom + scrolled, width, height });
    }
  }
  function place(shape) {
    const { left, top, bottom, width, height } = places.get(shape);
    return { left, top: top - scrolled, bottom: bottom - scrolled, width, height };
  }

  function choose() {
    let best = null, near = Infinity;
    for (const shape of shapes) {
      const box = place(shape);
      if (!box.width || box.bottom < -tall * 0.15 || box.top > tall * 1.15) continue;
      const away = Math.abs(box.top + box.height / 2 - tall / 2) - (shape === active ? tall * 0.06 : 0);
      if (away < near) { near = away; best = shape; }
    }
    if (best && best !== active) {
      active?.removeAttribute("data-held");
      active = best;
      special = null;
      turn = 0;
      turning = null;
      active.setAttribute("data-held", "");
      form();
    }
    return best;
  }

  function resize() {
    across = canvas.clientWidth || innerWidth;
    tall = canvas.clientHeight || innerHeight;
    wide = across / tall;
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
    canvas.height = Math.round(tall * ratio);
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

  function step(dt) {
    const from = state[flip], to = state[flip ^= 1];
    gl.useProgram(move.made);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.buffer);
    gl.viewport(0, 0, SIDE, rows);
    gl.disable(gl.BLEND);
    [from.pos, from.vel, goalTexture, cameraTexture].forEach((one, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, one); });
    gl.uniform1i(move.at("uPos"), 0);
    gl.uniform1i(move.at("uVel"), 1);
    gl.uniform1i(move.at("uGoal"), 2);
    gl.uniform1i(move.at("uCamera"), 3);
    gl.uniform2fv(move.at("uSeen"), seenSize);
    const box = place(active);
    gl.uniform2f(move.at("uOrigin"), (box.left + box.width / 2 - across / 2) * unit(), (tall / 2 - box.top - box.height / 2) * unit());
    gl.uniform1f(move.at("uTime"), clock);
    gl.uniform1f(move.at("uStep"), dt);
    gl.uniform1f(move.at("uSince"), since);
    gl.uniform1f(move.at("uTurn"), turn);
    gl.uniform1f(move.at("uFloor"), active.dataset.floor === "true" ? 1 : 0);
    gl.uniform1f(move.at("uEmit"), emit);
    gl.uniform4fv(move.at("uSource"), source);
    gl.uniform4f(move.at("uPointer"), pointer.x, pointer.y, 0.16, pointer.force);
    gl.uniform4fv(move.at("uShock[0]"), Array.from({ length: 4 }, (_, i) => shocks[i] ?? [0, 0, 0, 0]).flat());
    gl.uniform1fv(move.at("uBars[0]"), bars);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function paint() {
    const day = isLight();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    if (day) gl.clearColor(1, 1, 1, 1); else gl.clearColor(9 / 255, 9 / 255, 11 / 255, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(show.made);
    [state[flip].pos, tintTexture, goalTexture, cameraTexture].forEach((one, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, one); });
    gl.uniform1i(show.at("uPos"), 0);
    gl.uniform1i(show.at("uTint"), 1);
    gl.uniform1i(show.at("uGoal"), 2);
    gl.uniform1i(show.at("uCamera"), 3);
    gl.uniform2fv(show.at("uSeen"), seenSize);
    gl.uniform2f(show.at("uView"), wide, 1);
    gl.uniform2fv(show.at("uTilt"), tilt);
    gl.uniform1f(show.at("uDot"), ratio * 1.25 * Math.min(1.8, Math.sqrt(SIDE / rows)) * (active?.dataset.field === "picture" || seenSize[0] ? 1.55 : 1) * Math.max(1, tall / 1000));
    gl.uniform1f(show.at("uBlur"), ratio * 9);
    gl.uniform1f(show.at("uWall"), day ? 0.8 : 0.85);
    // Logos and pictures keep their own colours; only words glow where points pile up.
    gl.uniform1f(show.at("uCover"), day || ["picture", "logos"].includes(active?.dataset.field) || seenSize[0] ? 1 : 0.55);
    gl.uniform3fv(show.at("uHot"), hot);
    gl.uniform1f(show.at("uTime"), clock);
    gl.uniform1f(show.at("uThick"), thickness);
    gl.uniform4f(show.at("uPointer"), pointer.x, pointer.y, 0, pointer.force);
    gl.drawArrays(gl.POINTS, 0, rows * SIDE);
  }

  function tick(now) {
    frame = 0;
    if (!choose()) { last = 0; return; }
    // The first shape is still being worked out.
    if (!formed) return;
    const passed = last ? now - last : 16;
    const dt = Math.min(passed / 1000, 1 / 30);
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
    if (seenSize[0] && camera?.readyState >= 2) {
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, cameraTexture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, camera);
    }
    step(dt);
    emit = 0;
    paint();
    if (prove()) run();
  }

  /** Looks once, when the first shape has landed, whether it is there: a driver may take it all and draw nothing. */
  function prove() {
    if (proven || since < 1.4) return true;
    const box = place(active), x = (box.left + box.width / 2) * ratio, y = canvas.height - (box.top + box.height / 2) * ratio;
    const w = Math.round(Math.min(box.width, 400) * ratio), h = Math.round(Math.min(box.height, 200) * ratio);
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
    if (still.matches) {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        if (!choose() || !formed) return;
        // Jump to the end of the flight and draw it once. A scroll only nudges it, and settles when it stops.
        const steps = active === settled ? 10 : 150;
        settled = active;
        clearTimeout(rest);
        if (steps === 10) rest = setTimeout(() => { settled = null; run(); }, 140);
        // A few steps are timed, after a warm-up, so a slow computer gets fewer points here too.
        const done = () => { gl.readPixels(0, 0, 1, 1, gl.RGBA_INTEGER, gl.UNSIGNED_INT, new Uint32Array(4)); return performance.now(); };
        let started = 0;
        for (let i = 0; i < steps; i += 1) {
          since = 3; clock += 1 / 60; step(1 / 60);
          if (i === 2) started = done();
          if (i !== 6) continue;
          for (let each = (done() - started) / 4; each > 5 && rows > SIDE / 8; each /= 2) rows /= 2;
        }
        paint();
        prove();
      });
      return;
    }
    frame ||= requestAnimationFrame(tick);
  }

  try { setup(); } catch { giveUp(); return null; }
  resize();

  let settle = 0;
  addEventListener("resize", () => {
    // A phone's address bar comes and goes while scrolling; the canvas is as tall as the window ever gets.
    if (canvas.clientWidth === across && canvas.clientHeight === tall) return;
    resize();
    clearTimeout(settle);
    settle = setTimeout(() => form(false), 120);
    run();
  });
  addEventListener("scroll", () => { scrolled = scrollY; run(); }, { passive: true });
  addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch") return;
    pointer.x = (event.clientX - across / 2) * unit();
    pointer.y = (tall / 2 - event.clientY) * unit();
    pointer.wanted = 1;
  }, { passive: true });
  document.addEventListener("pointerleave", () => { pointer.wanted = 0; });
  light.addEventListener("change", () => form(false));
  new MutationObserver(() => form(false)).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
  // The graphics driver can restart (sleep, an update): the field is built again and carries on.
  canvas.addEventListener("webglcontextlost", (event) => { event.preventDefault(); cancelAnimationFrame(frame); frame = -1; });
  canvas.addEventListener("webglcontextrestored", () => {
    if (over) return;
    try { setup(); } catch { return giveUp(); }
    frame = 0;
    form();
  });
  // Anything that grows or shrinks moves what is below it.
  new ResizeObserver(() => { measure(); run(); }).observe(document.body);
  document.fonts.ready.then(() => { measure(); form(); });
  run();

  const api = {
    /** Holds something else for a while: { words, color }, { kind: "wheel" } or { kind: "bars" }. */
    hold(what) { special = what; turn = 0; turning = null; return form(); },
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
    refresh: () => form(),
    get shape() { return active; },
    get still() { return still.matches; },
    wait,
  };
  return api;
}
