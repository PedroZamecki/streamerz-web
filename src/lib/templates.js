// Multi-template Overlay Studio defaults, validation, live HTML generators, and .streamerz ZIP packaging.
import { zipSync, strToU8 } from "fflate";

const STUDIO_DRAFT_KEY = "streamerz.studio.v3";
const LEGACY_DRAFT_KEY = "streamerz.studio.v2";
export const UUID_RE = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
export const HEX_RE = /^#[\da-f]{6}$/i;

export const TEMPLATE_DEFAULTS = {
  clock: {
    template_kind: "clock",
    title: "Liquid Glass Clock",
    config: {
      label: "LOCAL TIME",
      color: "#f8fafc",
      accent: "#22d3ee",
      size: 64,
      seconds: false,
      hours12: false,
      preset: "glass",
    },
  },
  goal: {
    template_kind: "goal",
    title: "Monthly Sub Goal",
    config: {
      label: "Monthly Sub Goal",
      current: 68,
      target: 100,
      unit: "subs",
      accent: "#a855f7",
      secondary: "#22d3ee",
      preset: "glass",
      showPercent: true,
    },
  },
  "now-playing": {
    template_kind: "now-playing",
    title: "Now Playing Glass",
    config: {
      accent: "#22d3ee",
      preset: "glass",
      showProgress: true,
      sampleTrack: "Midnight Signal",
      sampleArtist: "Kairo Wave",
    },
  },
  "starting-soon": {
    template_kind: "starting-soon",
    title: "Starting Soon",
    config: {
      headline: "Stream starts shortly",
      subtext: "Checking audio, OBS scenes, and chat feeds",
      minutes: 5,
      accent: "#6366f1",
      secondary: "#22d3ee",
      preset: "glass",
    },
  },
};

export function createDraft(kind = "clock") {
  const base = TEMPLATE_DEFAULTS[kind] ?? TEMPLATE_DEFAULTS.clock;
  return {
    id: crypto.randomUUID(),
    template_kind: base.template_kind,
    title: base.title,
    config: structuredClone(base.config),
  };
}

export function normalizeConfig(kind, raw = {}) {
  const base = (TEMPLATE_DEFAULTS[kind] ?? TEMPLATE_DEFAULTS.clock).config;
  const out = structuredClone(base);
  for (const key of Object.keys(base)) {
    if (!Object.hasOwn(raw, key)) continue;
    const def = base[key];
    const val = raw[key];
    if (typeof def === "boolean" && typeof val === "boolean") out[key] = val;
    else if (typeof def === "number" && Number.isFinite(Number(val))) out[key] = Number(val);
    else if (typeof def === "string" && typeof val === "string") {
      if (HEX_RE.test(def)) {
        if (HEX_RE.test(val)) out[key] = val;
      } else {
        out[key] = val.slice(0, 120);
      }
    }
  }
  return out;
}

function draftState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STUDIO_DRAFT_KEY));
    if (saved?.drafts && Object.hasOwn(TEMPLATE_DEFAULTS, saved.active)) return saved;
  } catch {}

  try {
    const legacy = JSON.parse(localStorage.getItem(LEGACY_DRAFT_KEY));
    const kind = legacy?.template_kind;
    if (Object.hasOwn(TEMPLATE_DEFAULTS, kind)) {
      return { active: kind, drafts: { [kind]: legacy } };
    }
  } catch {}

  return { active: "clock", drafts: {} };
}

export function readStudioDraft(kind) {
  try {
    const { active, drafts } = draftState();
    const raw = drafts[kind ?? active];
    if (
      raw &&
      UUID_RE.test(raw.id) &&
      Object.hasOwn(TEMPLATE_DEFAULTS, raw.template_kind) &&
      typeof raw.title === "string" &&
      raw.title.trim().length > 0 &&
      raw.title.length <= 60
    ) {
      return {
        id: raw.id,
        template_kind: raw.template_kind,
        title: raw.title,
        config: normalizeConfig(raw.template_kind, raw.config ?? {}),
      };
    }
  } catch {}
  return null;
}

export function writeStudioDraft(draft) {
  try {
    const { drafts } = draftState();
    drafts[draft.template_kind] = draft;
    localStorage.setItem(STUDIO_DRAFT_KEY, JSON.stringify({ active: draft.template_kind, drafts }));
    return true;
  } catch {
    return false;
  }
}

function buildClockHtml() {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Clock</title>
<style>
html,body{margin:0;background:transparent;font-family:system-ui,-apple-system,sans-serif;}
#wrap{display:inline-flex;flex-direction:column;gap:6px;padding:18px 26px;border-radius:18px;color:var(--c,#f8fafc);}
#wrap[data-preset="glass"]{background:rgba(12,15,24,.64);backdrop-filter:blur(16px) saturate(160%);border:1px solid rgba(255,255,255,.18);box-shadow:inset 0 1px 0 rgba(255,255,255,.22),0 16px 36px rgba(0,0,0,.45);}
#wrap[data-preset="neon"]{background:rgba(8,10,18,.82);border:1.5px solid var(--a,#22d3ee);box-shadow:0 0 24px color-mix(in oklab,var(--a,#22d3ee) 45%,transparent);}
#wrap[data-preset="broadcast"]{background:#0d111a;border-left:4px solid var(--a,#22d3ee);border-radius:10px;}
#wrap[data-preset="minimal"]{text-shadow:0 2px 10px rgba(0,0,0,.78);padding:8px 12px;}
#time{font-weight:750;font-variant-numeric:tabular-nums;line-height:1;letter-spacing:-0.04em;}
#label{font-size:13px;font-weight:650;letter-spacing:.14em;text-transform:uppercase;color:var(--a,#22d3ee);}
</style></head><body>
<div id="wrap" data-preset="glass"><div id="label"></div><div id="time"></div></div>
<script>
let s={};
function tick(){
  const now=new Date();
  time.textContent=now.toLocaleTimeString([],{hour:"2-digit",minute:"2-digit",second:s.seconds?"2-digit":undefined,hour12:s.format==="12 hours"});
}
streamerz.onSettings(v=>{
  s=v;
  wrap.dataset.preset=v.preset||"glass";
  wrap.style.setProperty("--c",v.color||"#f8fafc");
  wrap.style.setProperty("--a",v.accent||"#22d3ee");
  time.style.fontSize=(Number(v.size)||64)+"px";
  label.textContent=v.label||"";
  label.style.display=v.label?"":"none";
  tick();
});
setInterval(tick,1000);
</script></body></html>`;
}

function buildGoalHtml() {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Goal bar</title>
<style>
html,body{margin:0;background:transparent;font-family:system-ui,-apple-system,sans-serif;}
#card{width:460px;padding:18px 22px;border-radius:18px;color:#f8fafc;background:rgba(12,15,24,.7);backdrop-filter:blur(16px);border:1px solid rgba(255,255,255,.16);box-shadow:inset 0 1px 0 rgba(255,255,255,.22),0 16px 36px rgba(0,0,0,.45);}
#card[data-preset="minimal"]{background:transparent;border:0;box-shadow:none;text-shadow:0 2px 8px rgba(0,0,0,.8);}
#card[data-preset="broadcast"]{background:#0d111a;border-radius:10px;border-left:4px solid var(--a,#a855f7);}
.row{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:10px;gap:12px;}
#title{font-weight:700;font-size:16px;}
#count{font-variant-numeric:tabular-nums;font-weight:700;font-size:15px;opacity:.92;}
.track{height:14px;border-radius:999px;background:rgba(255,255,255,.14);overflow:hidden;}
#fill{height:100%;border-radius:999px;background:linear-gradient(90deg,var(--a,#a855f7),var(--b,#22d3ee));transition:width .45s ease;}
</style></head><body>
<div id="card" data-preset="glass"><div class="row"><span id="title"></span><span id="count"></span></div><div class="track"><div id="fill"></div></div></div>
<script>
streamerz.onSettings(v=>{
  card.dataset.preset=v.preset||"glass";
  card.style.setProperty("--a",v.accent||"#a855f7");
  card.style.setProperty("--b",v.secondary||"#22d3ee");
  const cur=Math.max(0,Number(v.current)||0);
  const target=Math.max(1,Number(v.target)||100);
  const pct=Math.min(100,Math.round((cur/target)*100));
  title.textContent=v.label||"Stream goal";
  count.textContent=cur+" / "+target+(v.unit?" "+v.unit:"")+(v.showPercent?" ("+pct+"%)":"");
  fill.style.width=pct+"%";
});
</script></body></html>`;
}

function buildNowPlayingHtml() {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Now playing</title>
<style>
html,body{margin:0;background:transparent;font-family:system-ui,-apple-system,sans-serif;}
#card{display:flex;align-items:center;gap:14px;width:410px;padding:14px 18px;border-radius:18px;color:#f8fafc;background:rgba(12,15,24,.72);backdrop-filter:blur(16px);border:1px solid rgba(255,255,255,.16);box-shadow:inset 0 1px 0 rgba(255,255,255,.2),0 16px 36px rgba(0,0,0,.45);}
#art{width:56px;height:56px;border-radius:12px;object-fit:cover;background:linear-gradient(135deg,var(--a,#22d3ee),#6366f1);flex-shrink:0;}
.meta{min-width:0;flex:1;}
#track{font-weight:700;font-size:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
#artist{font-size:13px;opacity:.78;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.bar{height:5px;border-radius:999px;background:rgba(255,255,255,.16);margin-top:10px;overflow:hidden;}
#prog{height:100%;width:42%;background:var(--a,#22d3ee);transition:width .4s linear;}
</style></head><body>
<div id="card"><img id="art" alt=""/><div class="meta"><div id="track">Nothing playing</div><div id="artist">Open Spotify locally</div><div class="bar" id="bar"><div id="prog"></div></div></div></div>
<script>
let cfg={};
streamerz.onSettings(v=>{
  cfg=v;
  card.style.setProperty("--a",v.accent||"#22d3ee");
  bar.style.display=v.showProgress===false?"none":"";
  if(v.sampleTrack&&track.textContent==="Nothing playing"){
    track.textContent=v.sampleTrack;
    artist.textContent=v.sampleArtist||"";
  }
});
if(streamerz.song){
  streamerz.song(s=>{
    if(!s||!s.title)return;
    track.textContent=s.title;
    artist.textContent=s.artist||"";
    if(s.cover)art.src=s.cover;
  });
}
if(streamerz.position){
  streamerz.position(p=>{
    if(p&&p.duration>0)prog.style.width=Math.min(100,(p.position/p.duration)*100)+"%";
  });
}
</script></body></html>`;
}

function buildStartingSoonHtml() {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Starting soon</title>
<style>
html,body{margin:0;width:100%;height:100%;background:radial-gradient(circle at 20% 20%,color-mix(in oklab,var(--a,#6366f1) 34%,#090b10),#090b10 68%);font-family:system-ui,-apple-system,sans-serif;color:#f8fafc;display:grid;place-items:center;}
#panel{padding:44px 58px;border-radius:28px;text-align:center;background:rgba(14,18,29,.64);backdrop-filter:blur(22px);border:1px solid rgba(255,255,255,.16);box-shadow:inset 0 1px 0 rgba(255,255,255,.22),0 24px 64px rgba(0,0,0,.55);}
#headline{margin:0;font-size:48px;letter-spacing:-0.04em;}
#subtext{margin:12px 0 28px;font-size:18px;opacity:.8;}
#timer{font-size:74px;font-weight:800;font-variant-numeric:tabular-nums;letter-spacing:-0.04em;color:var(--b,#22d3ee);}
</style></head><body>
<div id="panel"><h1 id="headline">Stream starts shortly</h1><p id="subtext"></p><div id="timer">05:00</div></div>
<script>
let remaining=300;
function render(){
  const m=String(Math.floor(remaining/60)).padStart(2,"0");
  const s=String(remaining%60).padStart(2,"0");
  timer.textContent=m+":"+s;
}
streamerz.onSettings(v=>{
  document.body.style.setProperty("--a",v.accent||"#6366f1");
  document.body.style.setProperty("--b",v.secondary||"#22d3ee");
  headline.textContent=v.headline||"Stream starts shortly";
  subtext.textContent=v.subtext||"";
  remaining=Math.max(1,Number(v.minutes)||5)*60;
  render();
});
setInterval(()=>{if(remaining>0){remaining--;render();}},1000);
</script></body></html>`;
}

const TEMPLATE_ICONS = {
  clock: "lucide:clock",
  goal: "lucide:target",
  "now-playing": "lucide:music",
  "starting-soon": "lucide:timer",
};

function templateMetadata(design, kind, name, { width, height, requires } = {}) {
  const icon =
    typeof design.icon === "string" && design.icon.trim()
      ? design.icon.trim()
      : TEMPLATE_ICONS[kind] ?? TEMPLATE_ICONS.clock;
  const category =
    typeof design.category === "string" && design.category.trim()
      ? design.category.trim()
      : "overlays";
  const hasActions =
    (Array.isArray(design.actions) && design.actions.length > 0) ||
    (Array.isArray(design.commands) && design.commands.length > 0) ||
    (Array.isArray(design.timers) && design.timers.length > 0);
  const hideActions =
    typeof design.hideActions === "boolean" ? design.hideActions : hasActions ? true : undefined;

  return {
    id: "streamerz.web." + design.id,
    version: "1.0.0",
    author: design.author || "",
    icon,
    category,
    ...(hideActions ? { hideActions: true } : {}),
    ...(requires ? { requires } : {}),
    pages: [{ file: "index.html", title: name, width, height }],
  };
}

export function buildManifest(design) {
  const kind = design.template_kind || "clock";
  const cfg = normalizeConfig(kind, design.config);
  const name = (design.title || TEMPLATE_DEFAULTS[kind].title).trim();

  if (kind === "goal") {
    return {
      format: 1,
      name,
      meta: {
        description: "Customizable goal progress bar exported from Streamerz Overlay Studio.",
        variables: [
          { name: "label", label: "Goal label", kind: "text", default: cfg.label },
          { name: "current", label: "Current", kind: "integer", default: cfg.current },
          { name: "target", label: "Target", kind: "integer", default: cfg.target },
          { name: "unit", label: "Unit", kind: "text", default: cfg.unit },
          { name: "accent", label: "Primary bar color", kind: "color", default: cfg.accent },
          { name: "secondary", label: "End gradient color", kind: "color", default: cfg.secondary },
          { name: "preset", label: "Style", kind: "choice", default: cfg.preset, options: ["glass", "minimal", "broadcast"] },
          { name: "showPercent", label: "Show percent", kind: "boolean", default: cfg.showPercent },
        ],
        files: [{ name: "index.html" }],
        template: templateMetadata(design, kind, name, { width: 520, height: 140 }),
      },
    };
  }

  if (kind === "now-playing") {
    return {
      format: 1,
      name,
      meta: {
        description: "Local Spotify Now Playing glass card exported from Streamerz Overlay Studio.",
        variables: [
          { name: "accent", label: "Accent color", kind: "color", default: cfg.accent },
          { name: "showProgress", label: "Show progress bar", kind: "boolean", default: cfg.showProgress },
          { name: "sampleTrack", label: "Fallback title", kind: "text", default: cfg.sampleTrack },
          { name: "sampleArtist", label: "Fallback artist", kind: "text", default: cfg.sampleArtist },
        ],
        files: [{ name: "index.html" }],
        template: templateMetadata(design, kind, name, {
          width: 460,
          height: 120,
          requires: ["spotify"],
        }),
      },
    };
  }

  if (kind === "starting-soon") {
    return {
      format: 1,
      name,
      meta: {
        description: "Starting Soon screen with countdown exported from Streamerz Overlay Studio.",
        variables: [
          { name: "headline", label: "Headline", kind: "text", default: cfg.headline },
          { name: "subtext", label: "Subtext", kind: "text", default: cfg.subtext },
          { name: "minutes", label: "Countdown minutes", kind: "integer", default: cfg.minutes },
          { name: "accent", label: "Backdrop glow", kind: "color", default: cfg.accent },
          { name: "secondary", label: "Timer color", kind: "color", default: cfg.secondary },
        ],
        files: [{ name: "index.html" }],
        template: templateMetadata(design, kind, name, { width: 1920, height: 1080 }),
      },
    };
  }

  // Default: clock
  return {
    format: 1,
    name,
    meta: {
      description: "Customizable stream clock exported from Streamerz Overlay Studio.",
      variables: [
        { name: "format", label: "Format", kind: "choice", default: cfg.hours12 ? "12 hours" : "24 hours", options: ["24 hours", "12 hours"] },
        { name: "seconds", label: "Show seconds", kind: "boolean", default: cfg.seconds },
        { name: "label", label: "Label", kind: "text", default: cfg.label },
        { name: "color", label: "Text color", kind: "color", default: cfg.color },
        { name: "accent", label: "Accent color", kind: "color", default: cfg.accent },
        { name: "size", label: "Size", kind: "slider", default: cfg.size, min: 24, max: 160, step: 2 },
        { name: "preset", label: "Style", kind: "choice", default: cfg.preset, options: ["glass", "neon", "broadcast", "minimal"] },
      ],
      files: [{ name: "index.html" }],
      template: templateMetadata(design, kind, name, { width: 460, height: 180 }),
    },
  };
}

export function packageOverlay(design) {
  const kind = design.template_kind || "clock";
  const manifest = buildManifest(design);
  const html =
    kind === "goal"
      ? buildGoalHtml()
      : kind === "now-playing"
        ? buildNowPlayingHtml()
        : kind === "starting-soon"
          ? buildStartingSoonHtml()
          : buildClockHtml();
  const actions = {
    data: {
      actions: Array.isArray(design.actions) ? design.actions : [],
      commands: Array.isArray(design.commands) ? design.commands : [],
      timers: Array.isArray(design.timers) ? design.timers : [],
    },
  };
  return zipSync(
    {
      "template.json": strToU8(JSON.stringify(manifest, null, 2)),
      "actions.json": strToU8(JSON.stringify(actions, null, 2)),
      "files/index.html": strToU8(html),
    },
    { level: 0 },
  );
}
