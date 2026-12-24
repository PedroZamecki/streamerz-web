// The Overlay Studio page: one draft per design, its palette, a local simulator and the outputs.
// Runs under script-src 'self' and writes no style attributes: design values go to the predefined
// rules of /studio-live.css through CSSOM, already validated.
import { apiJson, downloadOverlayZip, getCurrentSession } from "./client-api.js";
import { iconButton, listRow } from "./dom.js";
import { translator } from "./i18n.js";
import { ICONS, iconEl } from "./icons.js";
import { renderOverlay } from "./overlay-runtime.js";
import { PRESETS, ROLES, contrast, contrastReport, extractPalette, fixContrast, normalizeHex, parseHex } from "./palette.js";
import { buildPrompt } from "./studio-prompt.js";
import {
  CLOUD_KINDS,
  TEMPLATE_DEFAULTS,
  buildManifest,
  createDraft,
  normalizeConfig,
  paletteOf,
  readStudioDraft,
  sourceSize,
  stageSize,
  withPalette,
  writeStudioDraft,
} from "./templates.js";

const locale = document.documentElement.lang;
const t = translator(locale);
const el = (id) => document.getElementById(id);
const all = (selector, root = document) => [...root.querySelectorAll(selector)];
const form = el("studio-form");
const status = el("studio-status");

const KIND_NAMES = {
  clock: "Clock",
  goal: "Goal",
  "now-playing": "Now Playing",
  "starting-soon": "Starting Soon",
  "alert-card": "Alert Card",
  "multi-chat": "Multi-Chat Box",
  "camera-frame": "Camera / Vertical Frame",
};
const ROLE_NAMES = { primary: "Primary", accent: "Accent", background: "Background", surface: "Surface", text: "Text" };
const APPLIED = {
  primary: "Primary applied",
  accent: "Accent applied",
  background: "Background applied",
  surface: "Surface applied",
  text: "Text color applied",
};
const SUGGESTIONS = {
  clock: ["goal", "now-playing"],
  goal: ["alert-card", "multi-chat"],
  "now-playing": ["camera-frame", "clock"],
  "starting-soon": ["clock", "now-playing"],
  "alert-card": ["goal", "multi-chat"],
  "multi-chat": ["camera-frame", "alert-card"],
  "camera-frame": ["multi-chat", "now-playing"],
};
const USES = {
  clock: "Local time for any scene.",
  goal: "Show how close the stream is to a goal.",
  "now-playing": "The song playing on Spotify.",
  "starting-soon": "A countdown before the stream.",
  "alert-card": "Celebrate follows, subs and tips.",
  "multi-chat": "Every platform's chat in one box.",
  "camera-frame": "A rim around your camera.",
};
const TARGETS = {
  sub: "alert-card",
  follow: "alert-card",
  tip: "alert-card",
  chat: "multi-chat",
  song: "now-playing",
  goal: "goal",
};
const SONGS = [
  ["Midnight Signal", "Kairo Wave"],
  ["Soft Focus", "Luma Drift"],
  ["Daybreak", "North Arcade"],
];
const CHATTERS = [
  ["Twitch", "Alex", "Hello from chat!"],
  ["YouTube", "Sam", "This looks great."],
  ["Kick", "TheExtraordinarilyLongViewerName", "A long name has to wrap without breaking the box."],
  ["TikTok", "Jo", "Good luck on the next round!"],
];

// Design values reach the stylesheet only through these predefined rules.
// The editor never waits for it: a sheet that arrives late is painted when it does.
const liveLink = el("studio-live");
const liveRules = new Map();
function setVars(selector, vars) {
  if (!liveRules.size) for (const item of liveLink.sheet?.cssRules ?? []) liveRules.set(item.selectorText, item);
  const rule = liveRules.get(selector);
  if (!rule) return;
  for (const [name, value] of Object.entries(vars)) rule.style.setProperty(name, value);
}
const paletteVars = (colors, prefix = "--ov-") =>
  Object.fromEntries(ROLES.map((role) => [prefix + role, colors[role]]));

// --- Drafts ---------------------------------------------------------------------------------------

function newOverlay(kind) {
  const fresh = createDraft(kind);
  fresh.title = t(fresh.title);
  for (const key of ["label", "headline", "subtext"]) {
    if (fresh.config[key]) fresh.config[key] = t(fresh.config[key]);
  }
  return fresh;
}

// Drafts seen in this tab, so switching designs keeps them even when storage is blocked.
const memory = {};
const draftFor = (kind) => memory[kind] ?? readStudioDraft(kind);

// In the hash, so a search engine doesn't take each design for another page. Older links have it in the query.
const requested = new URLSearchParams(location.hash.slice(1) || location.search).get("template");
const initialKind = requested && Object.hasOwn(TEMPLATE_DEFAULTS, requested) ? requested : undefined;
let draft = readStudioDraft(initialKind) ?? newOverlay(initialKind);
memory[draft.template_kind] = draft;

function persist() {
  memory[draft.template_kind] = draft;
  status.textContent = writeStudioDraft(draft) ? t("Saved locally.") : t("Changes only in this tab");
}

const undo = {};
let activeSession = null;

// --- Simulator state: never saved, never exported -------------------------------------------------

const sim = {};
let alertTimer = 0;
function resetSim() {
  clearTimeout(alertTimer);
  Object.assign(sim, { companion: null, last: null, alert: null, chat: [], chats: 0, song: null, goal: null, steps: 0 });
}
resetSim();

/** Settings a simulated event uses on a design that isn't the one being edited. */
function companionConfig(kind) {
  const config = (draftFor(kind) ?? newOverlay(kind)).config;
  return withPalette(kind, { ...config, orientation: draft.config.orientation }, paletteOf(draft.config));
}

function sampleData(kind, config) {
  if (kind === "clock") return { now: new Date() };
  if (kind === "goal") return { current: sim.goal ?? undefined };
  if (kind === "now-playing") return sim.song ? { ...sim.song, progress: 0.25 } : { progress: 0.42 };
  if (kind === "alert-card") {
    return { alert: sim.alert ?? { name: t("Viewer name"), event: t("New follower"), icon: "bell", amount: "" } };
  }
  if (kind === "multi-chat") {
    return {
      lines: sim.chat.length
        ? sim.chat
        : [{ platform: "Twitch", user: t("Viewer name"), text: t("Chat messages show here.") }],
    };
  }
  return {};
}

// --- Preview --------------------------------------------------------------------------------------

function draw(node, selector, kind, config, data = sampleData(kind, config)) {
  setVars(selector, renderOverlay(node, kind, config, data, ICONS));
}

function stageScale() {
  const { width } = stageSize(draft.config.orientation);
  setVars(".studio-stage", { "--stage-scale": String((el("obs-stage").clientWidth || 1) / width) });
}

function paintMain() {
  const { template_kind: kind, config } = draft;
  const size = sourceSize(kind, config);
  setVars(".studio-source", { "--ov-w": size.width + "px", "--ov-h": size.height + "px" });
  draw(el("stage-render"), ".studio-source", kind, config);
}

function paintCompanion() {
  const kind = sim.companion === draft.template_kind ? null : sim.companion;
  el("stage-companion").hidden = !kind;
  el("sample-tag").hidden = !kind;
  if (!kind) return;
  const config = companionConfig(kind);
  const size = sourceSize(kind, config);
  const stage = stageSize(config.orientation);
  setVars(".studio-companion", {
    "--ov-w": size.width + "px",
    "--ov-h": size.height + "px",
    "--companion-scale": String(Math.min(1, (0.45 * stage.width) / size.width, (0.9 * stage.height) / size.height)),
  });
  draw(el("companion-render"), ".studio-companion", kind, config);
}

function paintZoom() {
  if (!el("zoom-dialog").open) return;
  const companion = sim.last === sim.companion && sim.companion !== draft.template_kind ? sim.companion : null;
  const kind = companion ?? draft.template_kind;
  const config = companion ? companionConfig(kind) : draft.config;
  const size = sourceSize(kind, config);
  const room = el("zoom-stage").clientWidth - 24;
  const scale = Math.min(1, room / size.width, (window.innerHeight * 0.55) / size.height);
  setVars(".studio-zoom", {
    "--ov-w": size.width + "px",
    "--ov-h": size.height + "px",
    "--zoom-scale": String(Math.max(0.05, scale)),
  });
  el("zoom-tag").hidden = !companion;
  draw(el("zoom-render"), ".studio-zoom", kind, config);
}

function paint() {
  const { template_kind: kind, config } = draft;
  const stage = stageSize(config.orientation);
  const size = sourceSize(kind, config);
  el("obs-stage").dataset.orientation = config.orientation;
  setVars(".studio-stage", { "--stage-w": stage.width + "px", "--stage-h": stage.height + "px" });
  stageScale();
  el("stage-size").textContent = t("Stage {size}", { size: `${stage.width} × ${stage.height}` });
  el("source-size").textContent = t("Source {size}", { size: `${size.width} × ${size.height}` });
  paintMain();
  paintCompanion();
  paintZoom();
  if (sim.alert) sim.alert.fresh = false;
}

// --- Palette --------------------------------------------------------------------------------------

function paintSwatches(buttons, colors, key) {
  for (const button of buttons) {
    const role = button.dataset[key];
    button.querySelector(".swatch-hex").textContent = colors[role];
    button.setAttribute(
      "aria-label",
      t(key === "proposal" ? "Apply {role} {color}" : "Edit {role} {color}", {
        role: t(ROLE_NAMES[role]),
        color: colors[role],
      }),
    );
  }
}

const samePalette = (a, b) => ROLES.every((role) => a[role] === b[role]);

function paintPalette() {
  const colors = paletteOf(draft.config);
  setVars(".studio-palette", paletteVars(colors));
  paintSwatches(all(".swatch[data-role]"), colors, "role");
  const preset = PRESETS.find((item) => samePalette(item.colors, colors));
  el("palette-name").textContent = preset?.name ?? t("Custom");
  for (const button of all(".preset")) button.setAttribute("aria-pressed", String(button.dataset.palette === preset?.id));
  el("undo-palette").disabled = !undo[draft.template_kind];
  paintContrast(colors);
}

const ratioText = (ratio) => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(ratio) + ":1";

function pairText(pair) {
  const values = { role: t(ROLE_NAMES[pair.role]), base: t(ROLE_NAMES[pair.base]), ratio: ratioText(pair.ratio), needed: pair.needed };
  const message =
    pair.over === "white"
      ? "{role} on {base} over white video: {ratio} (needs {needed}:1)"
      : pair.over === "black"
        ? "{role} on {base} over black video: {ratio} (needs {needed}:1)"
        : pair.over === "glow"
          ? "{role} on the glow: {ratio} (needs {needed}:1)"
          : "{role} on {base}: {ratio} (needs {needed}:1)";
  return t(message, values);
}

const VERDICTS = {
  pass: ["circle-check", "Contrast passes"],
  low: ["circle-alert", "Low contrast"],
  scene: ["info", "Depends on scene"],
};

function paintContrast(colors) {
  const report = contrastReport(colors, draft.template_kind, draft.config);
  const [icon, label] = VERDICTS[report.state];
  el("contrast").dataset.state = report.state;
  el("contrast-icon").replaceChildren(iconEl(icon, 16));
  const summaryRatio = report.worst
    ? `${t(label)} (${t(ROLE_NAMES[report.worst.role])}/${t(ROLE_NAMES[report.worst.base])} ${ratioText(report.worst.ratio)})`
    : t(label);
  el("contrast-text").textContent = summaryRatio;
  el("contrast-worst").textContent = report.worst
    ? t("Weakest pair: {pair}", { pair: pairText(report.worst) })
    : t("Parts of this design sit directly on your video, so no ratio can be promised.");
  el("contrast-list").replaceChildren(
    ...report.failures.map((pair) => {
      const item = document.createElement("li");
      item.textContent = pairText(pair);
      return item;
    }),
  );
  el("fix-contrast").hidden = report.state !== "low";
}

function applyColors(colors, message) {
  const kind = draft.template_kind;
  undo[kind] = paletteOf(draft.config);
  draft.config = withPalette(kind, draft.config, colors);
  persist();
  refresh();
  if (message) status.textContent = message;
}

// --- Form -----------------------------------------------------------------------------------------

function fieldsFor(kind) {
  return all("fieldset[data-for]", form).filter((block) => block.dataset.for.split(" ").includes(kind));
}

function populate() {
  const { template_kind: kind, config } = draft;
  for (const block of all("fieldset[data-for]", form)) {
    const active = block.dataset.for.split(" ").includes(kind);
    block.hidden = !active;
    block.disabled = !active;
  }
  for (const control of fieldsFor(kind).flatMap((block) => all("[data-key]", block))) {
    const value = config[control.dataset.key];
    if (control.type === "checkbox") control.checked = value;
    else if (control.type === "radio") control.checked = control.value === value;
    else control.value = String(value);
  }
  el("st-title").value = draft.title;
  for (const tab of all("#template-tabs button")) tab.setAttribute("aria-pressed", String(tab.dataset.kind === kind));
  for (const button of all(".sim-ratio button")) {
    button.setAttribute("aria-pressed", String(button.dataset.orientation === config.orientation));
  }
  el("editor-heading").textContent = t(KIND_NAMES[kind]);
  checkAlertChoice();
  paintCloudButtons();
}

function refresh() {
  el("st-size-val").textContent = String(draft.config.size ?? "");
  el("manifest-preview").textContent = JSON.stringify(buildManifest(draft), null, 2);
  paintPalette();
  paint();
  if (el("suggestions").open) paintSuggestions();
}

function checkAlertChoice() {
  const boxes = ["st-show-subs", "st-show-follows", "st-show-tips"].map(el);
  const none = draft.template_kind === "alert-card" && boxes.every((box) => !box.checked);
  boxes[0].setCustomValidity(none ? t("Keep at least one kind of alert on.") : "");
  return !none;
}

function syncFromForm(event) {
  // The image picker is not a setting.
  if (event?.target.id === "st-image") return;
  const { template_kind: kind } = draft;
  if (!checkAlertChoice()) {
    status.textContent = t("Keep at least one kind of alert on.");
    return;
  }
  // While a field is invalid, the last valid draft stays.
  if ([...form.elements].some((control) => control.willValidate && !control.validity.valid)) return;
  const raw = { ...draft.config };
  for (const control of fieldsFor(kind).flatMap((block) => all("[data-key]", block))) {
    const key = control.dataset.key;
    if (control.type === "radio" && !control.checked) continue;
    raw[key] = control.type === "checkbox" ? control.checked : control.value;
  }
  const next = normalizeConfig(kind, raw);
  if (kind === "goal" && (next.current !== draft.config.current || next.target !== draft.config.target)) {
    sim.goal = null;
    sim.steps = 0;
  }
  if (kind === "now-playing" && next.sampleTrack !== draft.config.sampleTrack) sim.song = null;
  if (kind === "alert-card") sim.alert = null;
  draft.title = el("st-title").value;
  draft.config = next;
  persist();
  refresh();
}

function switchTo(next) {
  draft = next;
  memory[draft.template_kind] = draft;
  resetSim();
  el("sim-status").textContent = "";
  populate();
  persist();
  refresh();
}

for (const tab of all("#template-tabs button")) {
  tab.addEventListener("click", () => {
    const kind = tab.dataset.kind;
    if (kind === draft.template_kind) return;
    switchTo(draftFor(kind) ?? newOverlay(kind));
    status.textContent = t("Loaded {name}.", { name: t(KIND_NAMES[kind]) });
  });
}

form.addEventListener("input", syncFromForm);
form.addEventListener("change", syncFromForm);

function confirmAsk(message, okLabel, compare = null) {
  const dialog = el("confirm-dialog");
  el("confirm-text").textContent = message;
  el("confirm-ok").textContent = okLabel;
  el("confirm-compare").hidden = !compare;
  if (compare) {
    setVars(".studio-compare", { ...paletteVars(compare.before, "--before-"), ...paletteVars(compare.after, "--after-") });
  }
  dialog.returnValue = "";
  dialog.showModal();
  return new Promise((done) => {
    dialog.addEventListener("close", () => done(dialog.returnValue === "ok"), { once: true });
  });
}

el("st-reset").addEventListener("click", async () => {
  const kind = draft.template_kind;
  const fresh = newOverlay(kind);
  const edited = draft.title !== fresh.title || JSON.stringify(draft.config) !== JSON.stringify(fresh.config);
  if (edited && !(await confirmAsk(t("Reset this design? Your edits to it are lost."), t("Reset")))) return;
  delete undo[kind];
  switchTo(fresh);
  status.textContent = t("Reset to defaults.");
});

for (const button of all("#backdrop-picker button")) {
  button.addEventListener("click", () => {
    el("obs-stage").dataset.backdrop = el("zoom-stage").dataset.backdrop = button.dataset.bg;
    for (const other of all("#backdrop-picker button")) other.setAttribute("aria-pressed", String(other === button));
  });
}

// --- Palette events -------------------------------------------------------------------------------

const editor = el("role-editor");
let editing = "primary";
for (const swatch of all(".swatch[data-role]")) {
  swatch.addEventListener("click", () => {
    editing = swatch.dataset.role;
    const color = paletteOf(draft.config)[editing];
    el("role-title").textContent = t(ROLE_NAMES[editing]);
    el("st-role-color").value = color.toLowerCase();
    el("st-role-hex").value = color;
    for (const other of all(".swatch[data-role]")) other.toggleAttribute("data-selected", other === swatch);
  });
}
el("st-role-color").addEventListener("input", () => {
  el("st-role-hex").value = el("st-role-color").value.toUpperCase();
});
el("st-role-hex").addEventListener("input", () => {
  const color = normalizeHex(el("st-role-hex").value);
  if (color) el("st-role-color").value = color.toLowerCase();
});
el("role-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const color = normalizeHex(el("st-role-hex").value);
  if (!color) return;
  editor.hidePopover();
  applyColors({ ...paletteOf(draft.config), [editing]: color }, t(APPLIED[editing]));
});

for (const button of all(".preset")) {
  button.addEventListener("click", () => {
    const preset = PRESETS.find((item) => item.id === button.dataset.palette);
    applyColors(preset.colors, t("{name} applied", { name: preset.name }));
  });
}

el("undo-palette").addEventListener("click", () => {
  const kind = draft.template_kind;
  const previous = undo[kind];
  if (!previous) return;
  delete undo[kind];
  draft.config = withPalette(kind, draft.config, previous);
  persist();
  refresh();
  status.textContent = t("Palette restored.");
});

el("fix-contrast").addEventListener("click", async () => {
  const before = paletteOf(draft.config);
  const after = fixContrast(before, draft.template_kind, draft.config);
  const report = contrastReport(after, draft.template_kind, draft.config);
  const changed = ROLES.filter((role) => before[role] !== after[role]).map((role) => `${t(ROLE_NAMES[role])} ${after[role]}`);
  const message = t("Change {changes}? The weakest pair becomes {ratio}.", {
    changes: changed.join(", "),
    ratio: ratioText(report.worst?.ratio ?? contrast(parseHex(after.text), parseHex(after.surface))),
  });
  if (await confirmAsk(message, t("Fix contrast"), { before, after })) applyColors(after, t("Contrast adjusted."));
});

// --- Image sampling -------------------------------------------------------------------------------

let proposal = null;
let generation = 0;

/** Decodes and downscales on this device; nothing is uploaded or kept. */
async function samplePixels(file) {
  if (!file.size || file.type === "image/svg+xml") throw new Error("unsupported");
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const canvas = document.createElement("canvas");
  try {
    const scale = Math.min(1, 128 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return extractPalette(context.getImageData(0, 0, canvas.width, canvas.height).data);
  } finally {
    bitmap.close();
    canvas.width = canvas.height = 0;
  }
}

async function useImage(files) {
  const run = ++generation;
  const note = el("image-status");
  const box = el("proposal");
  if (files.length !== 1) {
    note.textContent = files.length ? t("Choose one image.") : t("Choose an image file from this device.");
    return;
  }
  note.textContent = t("Reading image...");
  box.setAttribute("aria-busy", "true");
  let result;
  let failed = false;
  try {
    result = await samplePixels(files[0]);
  } catch {
    failed = true;
  }
  // A newer choice owns the proposal now.
  if (run !== generation) return;
  box.removeAttribute("aria-busy");
  if (failed || !result) {
    proposal = null;
    box.hidden = true;
    note.textContent = failed
      ? t("Couldn't read this image. Try PNG, JPEG or WebP.")
      : t("This image is transparent. Choose another.");
    return;
  }
  proposal = result.colors;
  setVars(".studio-proposal", paletteVars(proposal, "--prop-"));
  const buttons = all("[data-proposal]");
  paintSwatches(buttons, proposal, "proposal");
  for (const button of buttons) button.querySelector(".swatch-derived").hidden = !result.derived.has(button.dataset.proposal);
  box.hidden = false;
  note.textContent = t("Colors ready");
}

el("st-image").addEventListener("change", (event) => {
  const files = [...event.target.files];
  event.target.value = "";
  if (files.length) useImage(files);
});

const drop = el("st-drop");
for (const type of ["dragenter", "dragover"]) {
  drop.addEventListener(type, (event) => {
    event.preventDefault();
    drop.classList.add("dragging");
  });
}
drop.addEventListener("dragleave", (event) => {
  if (!drop.contains(event.relatedTarget)) drop.classList.remove("dragging");
});
drop.addEventListener("drop", (event) => {
  event.preventDefault();
  drop.classList.remove("dragging");
  const items = [...(event.dataTransfer.items ?? [])];
  if (items.some((item) => item.webkitGetAsEntry?.()?.isDirectory)) return useImage([]);
  useImage([...event.dataTransfer.files]);
});

for (const button of all("[data-proposal]")) {
  button.addEventListener("click", () => {
    const role = button.dataset.proposal;
    if (proposal) applyColors({ ...paletteOf(draft.config), [role]: proposal[role] }, t(APPLIED[role]));
  });
}
el("use-all").addEventListener("click", () => {
  if (proposal) applyColors(proposal, t("All colors applied."));
});

// --- Simulator ------------------------------------------------------------------------------------

function announce(message) {
  el("sim-status").textContent = message;
}

function simulate(action) {
  if (action === "clear") {
    resetSim();
    paint();
    announce(t("Samples cleared."));
    return;
  }
  const kind = TARGETS[action];
  const config = kind === draft.template_kind ? draft.config : companionConfig(kind);
  let message = "";

  if (kind === "alert-card") {
    const wanted = { sub: config.showSubs, follow: config.showFollows, tip: config.showTips };
    if (!wanted[action]) {
      announce(t("Hidden by your alert settings"));
      return;
    }
    const [name, event, icon] = {
      sub: ["Alex", "subscribed", "gift"],
      follow: ["Sam", "followed", "user-plus"],
      tip: ["Jo", "tipped", "hand-coins"],
    }[action];
    const amount =
      action === "tip" && config.showAmount
        ? new Intl.NumberFormat(locale, { style: "currency", currency: "USD" }).format(5)
        : "";
    sim.alert = { name, event: t(event), icon, amount, fresh: true };
    message = [name, sim.alert.event, amount].filter(Boolean).join(" ");
    clearTimeout(alertTimer);
    alertTimer = setTimeout(() => {
      sim.alert = null;
      if (sim.companion === "alert-card") sim.companion = null;
      paint();
    }, config.duration * 1000);
  } else if (action === "chat") {
    const [platform, user, words] = CHATTERS[sim.chats++ % CHATTERS.length];
    const line = { platform, user, text: t(words), time: new Date().toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" }) };
    sim.chat = [...sim.chat, line].slice(-12);
    message = `${platform}, ${user}: ${line.text}`;
  } else if (action === "song") {
    const shown = sim.song?.title ?? config.sampleTrack;
    const [title, artist] = SONGS[(SONGS.findIndex(([name]) => name === shown) + 1) % SONGS.length];
    sim.song = { title, artist };
    message = t("Now playing {track} by {artist}", { track: title, artist });
  } else {
    sim.steps++;
    const count =
      config.current >= config.target
        ? config.current
        : Math.min(config.target, config.current + Math.round(config.target * 0.1 * sim.steps));
    sim.goal = count;
    message =
      count >= config.target
        ? t("Goal reached")
        : t("Goal at {percent}%", { percent: Math.round((count / config.target) * 100) });
  }

  sim.last = kind;
  if (kind !== draft.template_kind) sim.companion = kind;
  paint();
  announce(message);
}

for (const button of all("[data-sim]")) button.addEventListener("click", () => simulate(button.dataset.sim));

for (const button of all(".sim-ratio button")) {
  button.addEventListener("click", () => {
    draft.config = normalizeConfig(draft.template_kind, { ...draft.config, orientation: button.dataset.orientation });
    for (const other of all(".sim-ratio button")) other.setAttribute("aria-pressed", String(other === button));
    persist();
    refresh();
  });
}

// --- Maximize -------------------------------------------------------------------------------------

const zoom = el("zoom-dialog");
el("st-maximize").addEventListener("click", () => {
  zoom.showModal();
  // The same controls, moved in and put back, so there is only ever one simulator.
  el("zoom-slot").append(el("simulator"));
  paintZoom();
});
zoom.addEventListener("close", () => el("simulator-slot").append(el("simulator")));

new ResizeObserver(() => {
  stageScale();
  paintZoom();
}).observe(el("obs-stage"));
window.addEventListener("resize", paintZoom);

// Only a visible clock needs a tick; redrawing anything else would restart its animations.
setInterval(() => {
  if (draft.template_kind !== "clock") return;
  paintMain();
  paintZoom();
}, 1000);

// --- Outputs --------------------------------------------------------------------------------------

function validForm() {
  checkAlertChoice();
  return form.reportValidity();
}

async function exportPackage(design) {
  try {
    await downloadOverlayZip(design);
    status.textContent = t("Download started.");
  } catch {
    status.textContent = t("Export failed. Check your connection and try again.");
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!validForm()) return;
  syncFromForm();
  exportPackage(draft);
});

const promptDialog = el("prompt-dialog");
function showPrompt(text, blocked) {
  el("prompt-text").value = text;
  el("prompt-status").textContent = blocked ? t("Your browser blocked the clipboard. Select the text and copy it.") : "";
  promptDialog.showModal();
  if (blocked) el("prompt-text").select();
}
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
el("st-copy-prompt").addEventListener("click", async () => {
  if (!validForm()) return;
  const text = buildPrompt(draft, locale);
  if (await copyText(text)) status.textContent = t("Prompt copied");
  else showPrompt(text, true);
});
el("st-view-prompt").addEventListener("click", () => {
  if (validForm()) showPrompt(buildPrompt(draft, locale), false);
});
el("prompt-copy").addEventListener("click", async () => {
  const area = el("prompt-text");
  if (await copyText(area.value)) el("prompt-status").textContent = t("Prompt copied");
  else {
    el("prompt-status").textContent = t("Your browser blocked the clipboard. Select the text and copy it.");
    area.select();
  }
});

// --- Smart suggestions ----------------------------------------------------------------------------

function paintSuggestions() {
  el("suggestion-list").replaceChildren(
    ...SUGGESTIONS[draft.template_kind].map((kind) => {
      const config = companionConfig(kind);
      const size = sourceSize(kind, config);
      const row = document.createElement("div");
      row.className = "suggestion";
      const mini = document.createElement("div");
      mini.className = "mini";
      mini.dataset.kind = kind;
      mini.inert = true;
      mini.setAttribute("aria-hidden", "true");
      const source = document.createElement("div");
      source.className = "mini-source";
      const render = document.createElement("div");
      source.append(render);
      mini.append(source);
      renderOverlay(render, kind, config, sampleData(kind, config), ICONS);
      const meta = document.createElement("div");
      meta.className = "list-row-meta";
      const name = document.createElement("strong");
      name.textContent = t(KIND_NAMES[kind]);
      const about = document.createElement("p");
      about.textContent = t(USES[kind]);
      const dims = document.createElement("p");
      dims.className = "tabular";
      dims.textContent = `${size.width} × ${size.height}`;
      meta.append(name, about, dims);
      const use = document.createElement("button");
      use.type = "button";
      use.className = "btn";
      use.dataset.use = kind;
      use.append(iconEl("palette", 15), document.createTextNode(t("Use palette")));
      use.addEventListener("click", () => usePalette(kind));
      row.append(mini, meta, use);
      return row;
    }),
  );
}

async function usePalette(kind) {
  const existing = draftFor(kind);
  if (existing && !(await confirmAsk(t("Replace its colors and orientation?"), t("Replace")))) return;
  const colors = paletteOf(draft.config);
  const orientation = draft.config.orientation;
  const target = existing ?? newOverlay(kind);
  if (existing) undo[kind] = paletteOf(existing.config);
  target.config = withPalette(kind, { ...target.config, orientation }, colors);
  switchTo(target);
  status.textContent = t("Loaded {name}.", { name: t(KIND_NAMES[kind]) });
  el("editor-heading").focus();
}

el("suggestions").addEventListener("toggle", () => {
  if (el("suggestions").open) paintSuggestions();
});

// --- Account: optional, and only for the kinds the service stores ----------------------------------

function paintCloudButtons() {
  const stored = CLOUD_KINDS.includes(draft.template_kind);
  el("st-save-cloud").hidden = el("st-publish-open").hidden = !activeSession || !stored;
  el("st-local-only").hidden = !activeSession || stored;
}

async function loadCloudLibrary() {
  if (!activeSession) return;
  try {
    const { designs } = await apiJson("/api/designs", { token: activeSession.access_token });
    const list = el("cloud-designs-list");
    list.replaceChildren();
    if (!designs.length) {
      const empty = document.createElement("p");
      empty.className = "muted";
      empty.textContent = t("No saved overlays yet.");
      list.appendChild(empty);
      return;
    }
    for (const item of designs) {
      const load = iconButton("wand", t("Load {name}", { name: item.title }), t("Load"));
      load.onclick = () => {
        try {
          switchTo({
            id: item.owned ? item.id : crypto.randomUUID(),
            template_kind: item.template_kind,
            title: item.title,
            config: normalizeConfig(item.template_kind, item.config),
          });
          status.textContent = t('Loaded "{name}".', { name: item.title });
        } catch {
          status.textContent = t("This design needs a newer Studio.");
        }
      };
      const download = iconButton("download", t("Download {name}", { name: item.title }), t("Download"));
      download.onclick = () => exportPackage(item);
      list.append(listRow(item.title, `${item.template_kind} | ${item.owned ? "Owned" : "Shared"}`, load, download));
    }
  } catch {}
}

el("st-save-cloud").addEventListener("click", async () => {
  if (!activeSession) return;
  const button = el("st-save-cloud");
  button.disabled = true;
  try {
    await apiJson("/api/designs/" + draft.id, {
      method: "PUT",
      token: activeSession.access_token,
      body: { template_kind: draft.template_kind, title: draft.title, config: draft.config },
    });
    status.textContent = t("Saved to account.");
    await loadCloudLibrary();
  } catch {
    status.textContent = t("Save failed.");
  } finally {
    button.disabled = false;
  }
});

const updateFeeNote = () => {
  const dollars = Number(el("pub-price").value) || 0;
  const sym = el("pub-currency").value === "BRL" ? "R$" : "$";
  el("pub-fee-note").textContent =
    dollars <= 0
      ? t("Free pack: instant claim and download.")
      : t("90/10 split: {creator} creator, {fee} platform fee.", {
          creator: sym + (dollars * 0.9).toFixed(2),
          fee: sym + (dollars * 0.1).toFixed(2),
        });
};
el("pub-price").addEventListener("input", updateFeeNote);
el("pub-currency").addEventListener("change", updateFeeNote);

el("st-publish-open").addEventListener("click", () => {
  const slug = draft.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
  el("pub-slug").value = slug.length >= 3 ? slug : "overlay-pack";
  const categories = { clock: "clocks", goal: "goals", "now-playing": "music", "starting-soon": "screens" };
  el("pub-category").value = categories[draft.template_kind] ?? "clocks";
  updateFeeNote();
});

el("publish-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!activeSession || !CLOUD_KINDS.includes(draft.template_kind)) return;
  const note = el("pub-status");
  const button = el("pub-submit");
  button.disabled = true;
  try {
    await apiJson("/api/marketplace", {
      method: "POST",
      token: activeSession.access_token,
      body: {
        slug: el("pub-slug").value.trim().toLowerCase(),
        title: draft.title.trim(),
        summary: el("pub-summary").value.trim(),
        category: el("pub-category").value,
        platforms: draft.template_kind === "now-playing" ? ["spotify", "local"] : ["local"],
        permissions: ["settings"],
        price_cents: Math.round((Number(el("pub-price").value) || 0) * 100),
        currency: el("pub-currency").value,
        template_kind: draft.template_kind,
        config: draft.config,
        version: "1.0.0",
      },
    });
    note.textContent = t("Published to Marketplace.");
    setTimeout(() => el("publish-dialog").close(), 700);
  } catch {
    note.textContent = t("Could not publish (check slug or summary).");
  } finally {
    button.disabled = false;
  }
});

// The editor is ready before any account service answers, and works when none does.
populate();
refresh();
if (!liveLink.sheet) liveLink.addEventListener("load", refresh, { once: true });

getCurrentSession().then(({ session, config }) => {
  el("studio-signin-callout").hidden = !config.enabled || Boolean(session);
  if (!session) return;
  activeSession = session;
  paintCloudButtons();
  el("cloud-library-card").hidden = false;
  el("cloud-user-badge").textContent = session.user?.email || t("Signed in");
  loadCloudLibrary();
});
