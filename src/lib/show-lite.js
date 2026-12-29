// Lightweight, crisp 2D canvas stage for "#show" on phones and compact devices.
// Runs only while "#show" is visible and tab is active; draws once under reduced motion.
import { BARS } from "./field-size.js";

const TAU = Math.PI * 2;
const SHIRTS = ["#9146ff", "#7a2ff0", "#53fc18", "#ff4d6d", "#25d0e8", "#ffc21a", "#b98aff", "#3fb7ff"];
const SKINS = ["#ffd9b8", "#f0b58a", "#c98a5e", "#8d5a3b", "#5f3b28"];
const WAGONS = ["#53fc18", "#ff0f3c", "#22dbe8", "#ffc233"];

function drawCrowd(ctx, w, h, act, t, dark) {
  const grad = ctx.createRadialGradient(w * 0.5, h * 0.62, 10, w * 0.5, h * 0.62, Math.max(w, h) * 0.55);
  grad.addColorStop(0, dark ? "rgba(145,70,255,0.28)" : "rgba(145,70,255,0.16)");
  grad.addColorStop(1, "rgba(145,70,255,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const rows = 5;
  for (let r = rows - 1; r >= 0; r -= 1) {
    const count = 9 + r * 2;
    const scale = 0.62 + (1 - r / (rows - 1)) * 0.52;
    const baseY = h * (0.48 + (1 - r / (rows - 1)) * 0.36);
    for (let i = 0; i < count; i += 1) {
      const seed = r * 31 + i * 17;
      const enter = Math.min(1, Math.max(0, (act - (i / count) * 0.45 - r * 0.08) / 0.55));
      const ease = 1 - (1 - enter) ** 3;
      const targetX = ((i + 0.5) / count) * (w * 0.92) + w * 0.04;
      const x = targetX - (1 - ease) * w * 0.65;
      const hop = Math.abs(Math.sin(t * (4.6 + (seed % 5) * 0.35) + seed)) * (10 + (seed % 4) * 3) * scale * ease;
      const y = baseY - hop;
      const s = Math.min(w, h) * 0.088 * scale;

      ctx.save();
      ctx.translate(x, y);
      // Body
      ctx.fillStyle = SHIRTS[seed % SHIRTS.length];
      ctx.beginPath();
      ctx.roundRect(-s * 0.48, -s * 0.4, s * 0.96, s * 1.05, s * 0.32);
      ctx.fill();
      // Raised cheering arms
      const wave = Math.sin(t * 7 + seed) * 0.35;
      ctx.strokeStyle = SHIRTS[seed % SHIRTS.length];
      ctx.lineWidth = s * 0.24;
      ctx.lineCap = "round";
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(side * s * 0.38, -s * 0.2);
        ctx.lineTo(side * s * 0.72, -s * (0.72 + wave * side));
        ctx.stroke();
      }
      // Head
      ctx.fillStyle = SKINS[seed % SKINS.length];
      ctx.beginPath();
      ctx.arc(0, -s * 0.76, s * 0.36, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }
}

function drawRecord(ctx, w, h, turn, bars, dark) {
  const cx = w / 2, cy = h / 2;
  const r = Math.min(w, h) * 0.3;

  // Live audio equalizer ring
  const count = 40;
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * TAU - Math.PI / 2;
    const mag = bars[Math.floor((i / count) * bars.length)] ?? 0.2;
    const len = r * (0.14 + mag * 0.56);
    const x1 = cx + Math.cos(angle) * (r * 1.08);
    const y1 = cy + Math.sin(angle) * (r * 1.08);
    const x2 = cx + Math.cos(angle) * (r * 1.08 + len);
    const y2 = cy + Math.sin(angle) * (r * 1.08 + len);
    ctx.strokeStyle = i % 2 ? "#1ed760" : "#38e8d8";
    ctx.lineWidth = Math.max(2.5, r * 0.055);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  // Vinyl disc
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = dark ? "#18181f" : "#1f1f26";
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fill();

  // Grooves
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.lineWidth = 1;
  for (let g = 0.45; g <= 0.9; g += 0.11) {
    ctx.beginPath();
    ctx.arc(0, 0, r * g, 0, TAU);
    ctx.stroke();
  }

  // Soft sheen
  ctx.fillStyle = "rgba(255,255,255,0.1)";
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, r * 0.96, -0.9, -0.35);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, r * 0.96, Math.PI - 0.9, Math.PI - 0.35);
  ctx.closePath();
  ctx.fill();

  // Spinning center label
  ctx.rotate(turn);
  ctx.fillStyle = "#ff8a3c";
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.36, 0, TAU);
  ctx.fill();
  ctx.fillStyle = "#fff0d0";
  for (let s = 0; s < 3; s += 1) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, r * 0.3, s * (TAU / 3), s * (TAU / 3) + 0.55);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = "#18181b";
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.08, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawWheelScene(ctx, w, h, wheelFn, turn) {
  const r = Math.min(w, h) * 0.43;
  // Draw the spinning wheel around center without rotating the top pointer
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate(-turn);
  ctx.translate(-w / 2, -h / 2);
  // Clip slightly inside so the static pointer from wheelFn isn't rotated with the disc
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, r * 1.03, 0, TAU);
  ctx.clip();
  wheelFn(ctx, { width: w, height: h });
  ctx.restore();

  // Crisp stationary red pointer at 12 o'clock
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.fillStyle = "#ff3358";
  ctx.beginPath();
  ctx.moveTo(-r * 0.11, -r * 1.12);
  ctx.lineTo(r * 0.11, -r * 1.12);
  ctx.lineTo(0, -r * 0.95);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawRose(ctx, w, h, t, dark) {
  const cx = w / 2, cy = h * 0.44;
  const r = Math.min(w, h) * 0.25;

  // Falling petals
  for (let i = 0; i < 20; i += 1) {
    const prog = ((i * 0.17 + t * (0.14 + (i % 4) * 0.03)) % 1);
    const px = ((i * 97) % 100) / 100 * w + Math.sin(t * 1.8 + i) * 16;
    const py = -12 + prog * (h + 24);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(t * (1 + (i % 3) * 0.4) + i);
    ctx.globalAlpha = Math.sin(prog * Math.PI) * 0.85;
    ctx.fillStyle = i % 3 ? "#e3122f" : "#ff6b7f";
    ctx.beginPath();
    ctx.ellipse(0, 0, 7, 4.5, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // Stem & leaves
  ctx.strokeStyle = "#2f8f45";
  ctx.lineWidth = Math.max(4, r * 0.12);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(cx, cy + r * 0.65);
  ctx.quadraticCurveTo(cx + r * 0.18, cy + r * 1.35, cx - r * 0.05, cy + r * 1.85);
  ctx.stroke();
  ctx.fillStyle = "#43b05c";
  for (const [side, dy] of [[-1, 1.25], [1, 1.05]]) {
    ctx.save();
    ctx.translate(cx + side * r * 0.42, cy + r * dy);
    ctx.rotate(side * -0.45);
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.42, r * 0.18, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // Layered rose blossom
  const layers = [
    [6, r * 0.92, "#9f0d24"],
    [5, r * 0.68, "#d91636"],
    [5, r * 0.45, "#f43f5e"],
    [4, r * 0.25, "#ff758f"],
  ];
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(Math.sin(t * 0.7) * 0.06);
  for (const [petals, rad, color] of layers) {
    ctx.fillStyle = color;
    for (let p = 0; p < petals; p += 1) {
      const a = (p / petals) * TAU + rad * 0.02;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * rad * 0.36, Math.sin(a) * rad * 0.36, rad * 0.56, 0, TAU);
      ctx.fill();
    }
  }
  ctx.strokeStyle = dark ? "rgba(255,160,180,0.45)" : "rgba(120,0,24,0.22)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.22, 0.2, TAU - 0.8);
  ctx.stroke();
  ctx.restore();
}

function drawHeart(ctx, w, h, beat, t, dark) {
  const cx = w / 2, cy = h * 0.5;
  const s = Math.min(w, h) * 0.3 * (1 + beat * 0.16);

  // Live scrolling ECG pulse line
  ctx.strokeStyle = dark ? "rgba(255,60,90,0.42)" : "rgba(225,29,72,0.32)";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  for (let x = 0; x <= w; x += 4) {
    const phase = ((x / w) * 2.2 - t * 0.9) % 1;
    const p = phase < 0 ? phase + 1 : phase;
    let spike = 0;
    if (p > 0.42 && p < 0.47) spike = -h * 0.08;
    else if (p >= 0.47 && p < 0.51) spike = h * 0.24;
    else if (p >= 0.51 && p < 0.56) spike = -h * 0.14;
    else if (p >= 0.62 && p < 0.7) spike = Math.sin((p - 0.62) / 0.08 * Math.PI) * h * 0.06;
    const y = cy - spike;
    if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Crisp glowing heart
  ctx.save();
  ctx.translate(cx, cy + s * 0.1);
  ctx.fillStyle = "#ff2447";
  ctx.shadowColor = "rgba(255,36,71,0.45)";
  ctx.shadowBlur = 18 * (0.5 + beat);
  ctx.beginPath();
  ctx.moveTo(0, s * 0.82);
  ctx.bezierCurveTo(-s * 1.25, s * 0.1, -s * 1.1, -s * 0.95, 0, -s * 0.32);
  ctx.bezierCurveTo(s * 1.1, -s * 0.95, s * 1.25, s * 0.1, 0, s * 0.82);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawSpokedWheel(ctx, x, y, r, angle, rimColor, spokeColor) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.strokeStyle = rimColor;
  ctx.lineWidth = Math.max(2.5, r * 0.22);
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.86, 0, TAU);
  ctx.stroke();

  ctx.strokeStyle = spokeColor;
  ctx.lineWidth = Math.max(1.5, r * 0.12);
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * TAU;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * r * 0.8, Math.sin(a) * r * 0.8);
    ctx.stroke();
  }
  ctx.fillStyle = spokeColor;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.22, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawTrain(ctx, w, h, act, turn, t, dark) {
  const ground = h * 0.78;
  const u = Math.min(w / 5.2, h / 2.2);
  const enter = Math.min(1, Math.max(0, act / 1.1));
  const slideX = (1 - enter) ** 2 * w * 0.85;

  // Rails & scrolling sleepers
  ctx.fillStyle = dark ? "#7c6550" : "#8a6a4c";
  const step = u * 0.34;
  const shift = (turn * u * 0.24) % step;
  for (let x = -step; x < w + step; x += step) {
    ctx.fillRect(x + shift, ground + 2, u * 0.12, u * 0.08);
  }
  ctx.fillStyle = dark ? "#9a95ad" : "#5a566b";
  ctx.fillRect(0, ground - 2, w, 4);

  const originX = w * 0.24 + slideX;
  const bounce = (car) => {
    const phase = turn * 1.6 - car * 1.25;
    return (Math.sin(phase) * 0.028 + Math.abs(Math.sin(phase * 0.5)) * 0.02) * u;
  };

  // Rising smoke puffs from chimney
  for (let i = 0; i < 7; i += 1) {
    const up = (i / 7 + t * 0.45) % 1;
    const sx = originX - u * 0.72 + up * up * u * 1.25;
    const sy = ground - u * 1.18 - Math.sqrt(up) * u * 0.65;
    ctx.fillStyle = dark ? `rgba(220,220,235,${(1 - up) * 0.45})` : `rgba(110,110,128,${(1 - up) * 0.42})`;
    ctx.beginPath();
    ctx.arc(sx, sy, u * (0.08 + up * 0.16), 0, TAU);
    ctx.fill();
  }

  // Engine (car 0)
  const eb = bounce(0);
  ctx.save();
  ctx.translate(originX, ground - eb);
  // Boiler & cab
  ctx.fillStyle = "#8b5cf6";
  ctx.beginPath();
  ctx.roundRect(-u * 0.88, -u * 0.85, u * 1.15, u * 0.56, u * 0.12);
  ctx.fill();
  ctx.fillStyle = "#5a468f";
  ctx.fillRect(-u * 0.96, -u * 0.86, u * 0.2, u * 0.58);
  ctx.fillRect(-u * 0.8, -u * 1.18, u * 0.18, u * 0.34); // stack
  ctx.fillStyle = "#ffc233";
  ctx.fillRect(-u * 0.84, -u * 1.22, u * 0.26, u * 0.06); // stack rim
  ctx.fillRect(-u * 0.48, -u * 0.96, u * 0.16, u * 0.12); // dome
  // Cab
  ctx.fillStyle = "#a565ff";
  ctx.beginPath();
  ctx.roundRect(u * 0.15, -u * 1.12, u * 0.58, u * 0.83, u * 0.06);
  ctx.fill();
  ctx.fillStyle = "#fff2d6";
  ctx.fillRect(u * 0.27, -u * 0.98, u * 0.34, u * 0.28);
  ctx.fillStyle = "#ffc233";
  ctx.fillRect(u * 0.08, -u * 1.18, u * 0.72, u * 0.08);
  // Cowcatcher & chassis
  ctx.fillStyle = "#ff3358";
  ctx.beginPath();
  ctx.moveTo(-u * 0.96, -u * 0.32);
  ctx.lineTo(-u * 1.16, -u * 0.08);
  ctx.lineTo(-u * 0.96, -u * 0.08);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#473770";
  ctx.fillRect(-u * 0.96, -u * 0.32, u * 1.72, u * 0.12);
  // Engine wheels (4) + rod
  const bigR = u * 0.22;
  const smallR = u * 0.13;
  drawSpokedWheel(ctx, -u * 0.86, -smallR, smallR, -turn * (bigR / smallR), "#ff3358", "#ffc233");
  for (const wx of [-u * 0.5, -u * 0.05, u * 0.42]) {
    drawSpokedWheel(ctx, wx, -bigR, bigR, -turn, "#ff3358", "#ffc233");
  }
  const rodX = Math.cos(-turn) * bigR * 0.5;
  const rodY = Math.sin(-turn) * bigR * 0.5;
  ctx.strokeStyle = "#fff2d6";
  ctx.lineWidth = Math.max(2.5, u * 0.045);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-u * 0.5 + rodX, -bigR + rodY);
  ctx.lineTo(u * 0.42 + rodX, -bigR + rodY);
  ctx.stroke();
  ctx.restore();

  // 4 colored wagons, each with out-of-phase bounce and 2 spinning spoked wheels
  const wheelR = u * 0.14;
  for (let i = 0; i < WAGONS.length; i += 1) {
    const wx = originX + u * (1.26 + i * 0.98);
    if (wx - u * 0.5 > w + 20) break;
    const wb = bounce(i + 1);
    ctx.save();
    ctx.translate(wx, ground - wb);
    // Coupler
    ctx.fillStyle = "#6f6a85";
    ctx.fillRect(-u * 0.52, -u * 0.28, u * 0.16, u * 0.06);
    // Body
    ctx.fillStyle = WAGONS[i];
    ctx.beginPath();
    ctx.roundRect(-u * 0.4, -u * 0.82, u * 0.82, u * 0.56, u * 0.07);
    ctx.fill();
    // Roof
    ctx.fillStyle = "#fff2d6";
    ctx.fillRect(-u * 0.44, -u * 0.87, u * 0.9, u * 0.07);
    // Windows
    ctx.fillStyle = "#ffe296";
    for (const winX of [-u * 0.28, -u * 0.06, u * 0.16]) {
      ctx.fillRect(winX, -u * 0.68, u * 0.14, u * 0.18);
    }
    // Undercarriage
    ctx.fillStyle = "#3f3859";
    ctx.fillRect(-u * 0.36, -u * 0.28, u * 0.74, u * 0.09);
    // Both wagon wheels spinning visibly
    const spin = -turn * (bigR / wheelR);
    drawSpokedWheel(ctx, -u * 0.22, -wheelR, wheelR, spin, "#52525b", "#ffc233");
    drawSpokedWheel(ctx, u * 0.24, -wheelR, wheelR, spin, "#52525b", "#ffc233");
    ctx.restore();
  }
}

function drawWordsScene(ctx, w, h, words, t, dark) {
  // Subtle ambient dots around the edges, never covering the words
  ctx.fillStyle = dark ? "rgba(120,175,255,0.28)" : "rgba(59,130,246,0.22)";
  for (let i = 0; i < 16; i += 1) {
    const a = (i / 16) * TAU + t * 0.18;
    const rx = w * 0.44, ry = h * 0.4;
    ctx.beginPath();
    ctx.arc(w / 2 + Math.cos(a) * rx, h / 2 + Math.sin(a) * ry, 2.5 + (i % 3), 0, TAU);
    ctx.fill();
  }

  const font = getComputedStyle(document.body).fontFamily;
  const maxW = w * 0.88;
  let size = Math.min(h * 0.34, w * 0.15);
  let rows = [words];
  while (size > 16) {
    ctx.font = `800 ${size}px ${font}`;
    rows = [""];
    for (const word of words.split(/\s+/)) {
      const next = `${rows.at(-1)} ${word}`.trim();
      if (rows.at(-1) && ctx.measureText(next).width > maxW) rows.push(word);
      else rows[rows.length - 1] = next;
    }
    if (rows.length * size * 1.08 <= h * 0.78 && rows.every((row) => ctx.measureText(row).width <= maxW)) break;
    size *= 0.9;
  }
  ctx.fillStyle = dark ? "#fafafa" : "#09090b";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const lineH = size * 1.08;
  rows.forEach((row, i) => {
    ctx.fillText(row, w / 2, h / 2 + (i - (rows.length - 1) / 2) * lineH);
  });
}

/** Lightweight 2D stage for `#show`. Returns null if 2D canvas is unavailable. */
export function startLiteShow(container) {
  const canvas = document.createElement("canvas");
  canvas.className = "show-stage";
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  container.append(canvas);

  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const light = matchMedia("(prefers-color-scheme: light)");
  const root = document.documentElement;
  const isDark = () => (root.dataset.theme ? root.dataset.theme === "dark" : !light.matches);

  const bars = new Float32Array(BARS).fill(0.18);
  let scene = { model: "crowd" };
  let act = 0, clock = 0, last = 0, raf = 0, active = false;
  let w = 320, h = 200;

  function size() {
    const rect = container.getBoundingClientRect();
    w = Math.max(1, Math.round(rect.width || 320));
    h = Math.max(1, Math.round(rect.height || 200));
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function render(now) {
    raf = 0;
    if (!active || document.hidden || scene?.blank) { last = 0; return; }
    const dt = last ? Math.min((now - last) / 1000, 0.05) : 0.016;
    last = now;
    if (!still.matches) {
      act += dt;
      clock += dt;
    } else {
      act = 6;
    }

    const [turn = 0, beat = 0] = scene.each?.(still.matches ? 9 : act, bars) ?? [];
    ctx.clearRect(0, 0, w, h);
    const dark = isDark();

    if (scene.wheel) drawWheelScene(ctx, w, h, scene.wheel, turn);
    else if (scene.words) drawWordsScene(ctx, w, h, scene.words, clock, dark);
    else if (scene.model === "crowd") drawCrowd(ctx, w, h, act, clock, dark);
    else if (scene.model === "record") drawRecord(ctx, w, h, turn, bars, dark);
    else if (scene.model === "rose") drawRose(ctx, w, h, clock, dark);
    else if (scene.model === "heart") drawHeart(ctx, w, h, beat, clock, dark);
    else if (scene.model === "train") drawTrain(ctx, w, h, act, turn, clock, dark);

    if (!still.matches) raf = requestAnimationFrame(render);
  }

  function kick() {
    if (!active || document.hidden || scene?.blank) return;
    if (!raf) raf = requestAnimationFrame(render);
  }

  size();
  new ResizeObserver(() => { size(); kick(); }).observe(container);
  new MutationObserver(() => kick()).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
  light.addEventListener("change", () => kick());
  addEventListener("visibilitychange", () => {
    if (document.hidden) { cancelAnimationFrame(raf); raf = 0; last = 0; }
    else kick();
  });

  return {
    play(next) {
      scene = next;
      act = 0;
      last = 0;
      canvas.hidden = Boolean(next?.blank);
      if (next?.blank) {
        cancelAnimationFrame(raf);
        raf = 0;
        ctx.clearRect(0, 0, w, h);
      } else {
        kick();
      }
    },
    setActive(on) {
      active = on;
      if (!on) { cancelAnimationFrame(raf); raf = 0; last = 0; }
      else kick();
    },
    get over() { return false; },
  };
}
