// The particle field behind the page. Every point lives on the GPU: two float textures hold where it is and how
// fast it goes, a fragment shader moves them all, and the page only says where each one should end up.
// An element with [data-field] is a shape: its own text, a picture or logos. The one nearest the middle of the
// window holds the particles, and they fly from one to the next as the page scrolls.
// Nothing runs while no shape is on screen, and with reduced motion each shape is drawn once.

const SIDE = 512;
const WALL_EVERY = 4;
const FAR = 2.7;
const BARS = 40;

const QUAD = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0., 1.); }`;

const MOVE = `#version 300 es
precision highp float;
uniform sampler2D uPos, uVel, uGoal, uCamera;
uniform float uTime, uStep, uSince, uTurn, uEmit, uFloor;
uniform vec2 uOrigin, uSeen;
uniform vec4 uPointer, uSource, uShock[4];
uniform float uBars[${BARS}];
layout(location = 0) out vec4 oPos;
layout(location = 1) out vec4 oVel;

float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 flow(vec3 p, float t) {
  vec3 a = vec3(sin(p.z * 2.3 + t) + cos(p.y * 1.9 - t), sin(p.x * 2.1 - t) + cos(p.z * 2.6 + t), sin(p.y * 2.4 + t) + cos(p.x * 1.7 - t));
  p = p * 2.7 + a * .6;
  return a + .5 * vec3(sin(p.z + t) + cos(p.y), sin(p.x) + cos(p.z - t), sin(p.y) + cos(p.x + t));
}

void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec4 pos = texelFetch(uPos, at, 0), vel = texelFetch(uVel, at, 0), goal = texelFetch(uGoal, at, 0);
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
    float ring = exp(-pow(length(d) - age * 2.1, 2.) * 55.) * exp(-age * 1.3) * uShock[i].w;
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
  oPos = vec4(pos.xyz, heat);
  oVel = vel;
}`;

const SHOW = `#version 300 es
precision highp float;
uniform sampler2D uPos, uTint, uGoal, uCamera;
uniform vec2 uView, uTilt, uSeen;
uniform float uDot, uBlur, uWall, uTime, uThick;
uniform vec4 uPointer;
uniform vec3 uHot;
out vec4 vTint;
out float vSize;
void main() {
  ivec2 at = ivec2(gl_VertexID % ${SIDE}, gl_VertexID / ${SIDE});
  vec4 pos = texelFetch(uPos, at, 0), tint = texelFetch(uTint, at, 0);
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
    float glint = exp(-pow(sin(p.x * .9 + p.y * .7 - uTime * .55), 2.) * 9.);
    vec2 away = pos.xy - uPointer.xy;
    lit = mix(.12, .8, front * front) + .34 * glint * front + .5 * exp(-dot(away, away) * 6.) * uPointer.w;
  }
  float light = lit * tint.a * min(1., pow(size / soft, 1.5)) * min(1., size) * (wall ? uWall * smoothstep(-3.6, -1., p.z) : 1.);
  vTint = vec4(mix(tint.rgb, uHot, min(1., pos.w * 1.2)), min(1., light * (1. + pos.w * 1.5)));
}`;

const PAINT = `#version 300 es
precision mediump float;
uniform float uCover;
in vec4 vTint;
in float vSize;
out vec4 color;
void main() {
  float round = vSize < 2.5 ? 1. : smoothstep(.5, .5 - 1. / vSize, length(gl_PointCoord - .5));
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
  if (!gl?.getExtension("EXT_color_buffer_float")) return null;

  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const light = matchMedia("(prefers-color-scheme: light)");
  const root = document.documentElement;
  const shapes = [...document.querySelectorAll("[data-field]")];
  const total = SIDE * SIDE;
  // A fixed shuffle: any first part of the particles draws the whole shape, so a slow computer just gets fewer.
  const order = new Uint32Array(total);
  for (let i = 0; i < total; i += 1) order[i] = i;
  let dice = 9;
  const random = () => {
    dice = (dice + 0x6d2b79f5) | 0;
    let mix = Math.imul(dice ^ (dice >>> 15), 1 | dice);
    mix = (mix + Math.imul(mix ^ (mix >>> 7), 61 | mix)) ^ mix;
    return ((mix ^ (mix >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = total - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const goals = new Float32Array(total * 4);
  const tints = new Uint8Array(total * 4);
  const pad = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const pictures = new Map();

  let move, show, spare, state, goalTexture, tintTexture;
  let rows = innerWidth < 700 ? SIDE / 4 : SIDE;
  let wide = 1, tall = 1, ratio = 1;
  let settled = null, rest = 0;
  let active = null, special = null, since = 0, clock = 0, last = 0, frame = 0, flip = 0, slow = 0, seen = 0;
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
    gl.texImage2D(gl.TEXTURE_2D, 0, format, SIDE, SIDE, 0, gl.RGBA, kind, data);
    return made;
  }

  function setup() {
    move = program(gl, QUAD, MOVE);
    show = program(gl, SHOW, PAINT);
    const start = new Float32Array(total * 4);
    for (let i = 0; i < total; i += 1) {
      const angle = random() * 6.283, far = 0.3 + random() * 2.4;
      start.set([Math.cos(angle) * far * 1.6, Math.sin(angle) * far, (random() - 0.6) * 2.2, 0], i * 4);
    }
    state = [0, 1].map(() => {
      const pos = texture(gl.RGBA32F, gl.FLOAT, start), vel = texture(gl.RGBA32F, gl.FLOAT, null);
      const buffer = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pos, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, vel, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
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

  /** Turns the pad into goals. `ink` paints every point the same; without it they keep the picture's colours. */
  function plot(box, scale, { ink, deep = 0, thick = 0.16, loose = 0.9 }) {
    const { width, height } = pad.canvas;
    const pixels = pad.getImageData(0, 0, width, height).data;
    const full = new Uint32Array(width * height);
    let count = 0;
    for (let i = 3, n = 0; i < pixels.length; i += 4, n += 1) if (pixels[i] > 110) full[count++] = n;
    const u = unit() / scale;
    thickness = deep ? 0 : thick;
    const content = total - total / WALL_EVERY;
    const day = isLight();
    const wallInk = day ? [161, 161, 170] : [113, 113, 122];
    const flat = active?.dataset.floor !== "true";
    const across = Math.round(Math.sqrt((total / WALL_EVERY) * wide)), down = Math.floor(total / WALL_EVERY / across);
    let n = 0, w = 0;
    for (let i = 0; i < total; i += 1) {
      const at = i * 4;
      if (i % WALL_EVERY === 0) {
        // The wall: a grid of dim lights across the whole window, bent like a big screen. Or the floor below a shape.
        const cell = Math.floor(order[i] / WALL_EVERY);
        const gx = (cell % across) / across - 0.5, gy = Math.floor(cell / across) / down - 0.5;
        if (flat) goals.set([gx * wide * 2.9, gy * 2.7, -0.55 + gx * gx * 1.5, 0], at);
        else goals.set([gx * wide * 4.4, -0.98, gy * 5 - 0.9, 0], at);
        tints.set([...wallInk, 255], at);
        w += 1;
        continue;
      }
      n += 1;
      const pick = order[i] / total;
      if (!count || random() < 0.035) {
        // Dust: a few points stay loose, in front and behind, so the space has depth.
        goals.set([(random() - 0.5) * wide * 2.6, (random() - 0.5) * 2.4, (random() - 0.55) * 2.6, 1], at);
        tints.set([...(ink ?? [161, 161, 170]), 120], at);
        continue;
      }
      const pixel = full[Math.floor(pick * count)];
      const px = pixel % width, py = Math.floor(pixel / width), c = pixel * 4;
      const rgb = ink ?? [pixels[c], pixels[c + 1], pixels[c + 2]];
      const shine = deep ? (rgb[0] * 0.3 + rgb[1] * 0.59 + rgb[2] * 0.11) / 255 - 0.35 : 0;
      goals.set([
        (px + 0.5 + (random() - 0.5) * loose - width / 2) * u, (height / 2 - py - 0.5 + (random() - 0.5) * loose) * u,
        (n % 5 < 3 ? -random() * 0.06 : -random()) * thick + shine * deep, 1,
      ], at);
      tints.set([...rgb, 255], at);
    }
    return content;
  }

  function clearPad(box) {
    const scale = Math.min(2, 1500 / Math.max(box.width, box.height));
    pad.canvas.width = Math.max(1, Math.round(box.width * scale));
    pad.canvas.height = Math.max(1, Math.round(box.height * scale));
    return scale;
  }

  function upload(restart = true) {
    gl.bindTexture(gl.TEXTURE_2D, goalTexture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SIDE, SIDE, gl.RGBA, gl.FLOAT, goals);
    gl.bindTexture(gl.TEXTURE_2D, tintTexture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SIDE, SIDE, gl.RGBA, gl.UNSIGNED_BYTE, tints);
    if (restart) since = 0;
    settled = null;
    run();
  }

  let job = 0;
  async function form(restart = true) {
    if (!active) return;
    const mine = job += 1;
    const element = active, kind = element.dataset.field;
    let box = element.getBoundingClientRect();
    if (!box.width || !box.height) return;
    // What visits the shape's place may use the whole room around it.
    if (special) box = { width: Math.min(innerWidth * 0.84, tall * 1.9), height: tall * 0.62 };
    const ink = isLight() ? [9, 9, 11] : [250, 250, 250];
    let options = { ink };
    if (special?.kind === "camera" && camera) {
      const scale = clearPad(box);
      const shape = camera.videoWidth / camera.videoHeight || 4 / 3;
      const h = Math.min(pad.canvas.height, pad.canvas.width / shape), w = h * shape;
      pad.fillStyle = "#fff";
      pad.fillRect((pad.canvas.width - w) / 2, (pad.canvas.height - h) / 2, w, h);
      seenSize = [w * unit() / scale, h * unit() / scale];
      plot(box, scale, { ink, deep: 0.0001, thick: 0.004 });
      return upload(restart);
    }
    seenSize = [0, 0];
    if (special?.kind === "wheel") {
      wheel(box);
      return upload(restart);
    }
    if (special?.kind === "bars") {
      equalizer(box);
      return upload(restart);
    }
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
        options = { thick: 0.22 };
        if (isLight() === false) lift();
      } else if (kind === "mark") {
        drawInside(images[0], box, 0, 0, box.width, box.height);
        options = { thick: 0.3, ink };
      } else {
        drawInside(images[0], box, 0, 0, box.width, box.height);
        options = { deep: 0.2, thick: 0.01 };
      }
    }
    if (mine !== job) return;
    plot(box, pad.canvas.width / box.width, options);
    upload(restart);
  }

  /** Black logos would vanish on the dark page: their black turns white, their colours stay. */
  function lift() {
    const { width, height } = pad.canvas;
    const image = pad.getImageData(0, 0, width, height);
    const p = image.data;
    for (let i = 0; i < p.length; i += 4) if (p[i + 3] && p[i] + p[i + 1] + p[i + 2] < 90) p[i] = p[i + 1] = p[i + 2] = 245;
    pad.putImageData(image, 0, 0);
  }

  function wheel(box) {
    clearPad({ width: 2, height: 2 });
    pad.clearRect(0, 0, 9, 9);
    plot(box, 1, {});
    const size = Math.min(box.height * 1.05, box.width) * unit() * 0.5;
    const paints = ["#9146ff", "#fafafa", "#53fc18", "#3f3f46", "#ff0033", "#fafafa", "#25f4ee", "#3f3f46"].map(hex);
    for (let i = 0; i < total; i += 1) {
      if (i % WALL_EVERY === 0) continue;
      const angle = random() * Math.PI * 2, slice = Math.floor(angle / Math.PI * 4);
      const edge = (angle / Math.PI * 4) % 1;
      const far = edge < 0.03 ? random() : Math.sqrt(0.1 + random() * 0.9);
      goals.set([Math.cos(angle) * far * size, Math.sin(angle) * far * size, (random() - 0.5) * 0.08 + (1 - far) * 0.12, 1], i * 4);
      tints.set([...paints[slice], 255], i * 4);
    }
  }

  function equalizer(box) {
    clearPad({ width: 2, height: 2 });
    pad.clearRect(0, 0, 9, 9);
    plot(box, 1, {});
    const w = box.width * unit(), h = box.height * unit() * 1.1;
    for (let i = 0; i < total; i += 1) {
      if (i % WALL_EVERY === 0) continue;
      const bar = Math.floor(random() * BARS);
      goals.set([((bar + 0.16 + random() * 0.68) / BARS - 0.5) * w, (random() - 0.5) * h, (random() - 0.5) * 0.1, 2.1 + bar], i * 4);
      const mix = bar / BARS;
      tints.set([30 + 130 * mix, 215 - 90 * mix, 96 + 150 * mix, 255], i * 4);
    }
  }

  // ---- the loop ----

  function choose() {
    let best = null, near = Infinity;
    for (const shape of shapes) {
      const box = shape.getBoundingClientRect();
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
    wide = innerWidth / innerHeight;
    tall = innerHeight;
    ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(innerWidth * ratio);
    canvas.height = Math.round(innerHeight * ratio);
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
    const box = active.getBoundingClientRect();
    gl.uniform2f(move.at("uOrigin"), (box.left + box.width / 2 - innerWidth / 2) * unit(), (tall / 2 - box.top - box.height / 2) * unit());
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
    const took = last ? now - last : 16;
    const dt = Math.min(took / 1000, 1 / 30);
    last = now;
    // A computer that can't keep up gets half the points, and again until it can.
    seen += 1;
    slow = slow * 0.95 + took * 0.05;
    if (seen > 45 && slow > 26 && rows > SIDE / 8) { rows /= 2; seen = 0; slow = 16; }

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
    run();
  }

  function run() {
    if (still.matches) {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        if (!choose()) return;
        // Jump to the end of the flight and draw it once. A scroll only nudges it, and settles when it stops.
        const steps = active === settled ? 10 : 150;
        settled = active;
        clearTimeout(rest);
        if (steps === 10) rest = setTimeout(() => { settled = null; run(); }, 140);
        // A few steps are timed, after a warm-up, so a slow computer gets fewer points here too.
        const done = () => { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, new Float32Array(4)); return performance.now(); };
        let started = 0;
        for (let i = 0; i < steps; i += 1) {
          since = 3; clock += 1 / 60; step(1 / 60);
          if (i === 2) started = done();
          if (i !== 6) continue;
          for (let each = (done() - started) / 4; each > 5 && rows > SIDE / 8; each /= 2) rows /= 2;
        }
        paint();
      });
      return;
    }
    frame ||= requestAnimationFrame(tick);
  }

  try { setup(); } catch { return null; }
  resize();

  let settle = 0;
  addEventListener("resize", () => {
    if (innerWidth / innerHeight === wide && innerHeight === tall) return;
    resize();
    clearTimeout(settle);
    settle = setTimeout(() => form(false), 120);
    run();
  });
  addEventListener("scroll", run, { passive: true });
  addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch") return;
    pointer.x = (event.clientX - innerWidth / 2) * unit();
    pointer.y = (tall / 2 - event.clientY) * unit();
    pointer.wanted = 1;
  }, { passive: true });
  document.addEventListener("pointerleave", () => { pointer.wanted = 0; });
  light.addEventListener("change", () => form(false));
  new MutationObserver(() => form(false)).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
  // The graphics driver can restart (sleep, an update): the field is built again and carries on.
  canvas.addEventListener("webglcontextlost", (event) => { event.preventDefault(); cancelAnimationFrame(frame); frame = -1; });
  canvas.addEventListener("webglcontextrestored", () => { frame = 0; setup(); form(); });
  document.fonts.ready.then(() => { root.dataset.live = ""; form(); });
  run();

  const api = {
    /** Holds something else for a while: { words, color }, { kind: "wheel" } or { kind: "bars" }. */
    hold(what) { special = what; turn = 0; turning = null; return form(); },
    /** A wave from a point of the window, in pixels. */
    shock(x = innerWidth / 2, y = innerHeight / 2, force = 1) {
      shocks = [[(x - innerWidth / 2) * unit(), (tall / 2 - y) * unit(), clock, force], ...shocks].slice(0, 4);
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
