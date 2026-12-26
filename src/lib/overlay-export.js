// The stylesheet and the page script inside a .streamerz package.
import { STYLE_FONTS } from "./overlay-styles.js";

export const fontFaces = (folder) => STYLE_FONTS.map(([name, file, weight]) =>
  `@font-face { font-family: "${name}"; font-weight: ${weight}; font-display: swap; src: url("${folder}${file}.woff2") format("woff2"); }`).join("\n");

const CUT = `polygon(0 10px, 5px 10px, 5px 5px, 10px 5px, 10px 0, calc(100% - 10px) 0, calc(100% - 10px) 5px, calc(100% - 5px) 5px, calc(100% - 5px) 10px, 100% 10px,
  100% calc(100% - 10px), calc(100% - 5px) calc(100% - 10px), calc(100% - 5px) calc(100% - 5px), calc(100% - 10px) calc(100% - 5px), calc(100% - 10px) 100%,
  10px 100%, 10px calc(100% - 5px), 5px calc(100% - 5px), 5px calc(100% - 10px), 0 calc(100% - 10px))`;

const STYLE_CSS = `
.ov[data-style="poster"] { --title: "Bowlby One"; --body: "Barlow Condensed"; --wide: 1.32; --title-size: 0.8; font-weight: 600; }
.ov[data-style="poster"] .ov-song-title { inline-size: fit-content; max-inline-size: 100%; padding: 2px 12px 4px; background: var(--ov-text); color: var(--ov-surface); }
.ov[data-style="poster"] .ov-goal-title, .ov[data-style="poster"] .ov-headline { text-transform: uppercase; }
.ov[data-style="poster"] .ov-panel::before { content: ""; position: absolute; inset-block: 0; inset-inline-start: 0; inline-size: 12px; background: var(--ov-primary); }
.ov[data-style="poster"].ov-starting-soon { align-content: end; justify-items: start; text-align: start; padding: 9cqmin; background: radial-gradient(circle at 84% 26%, var(--ov-surface) 0 17cqmin, transparent 17.2cqmin), linear-gradient(107deg, transparent 66%, var(--ov-primary) 66.05%) var(--ov-background); }
.ov[data-style="poster"] .ov-headline { max-inline-size: 11ch; font-size: 15cqmin; line-height: 0.92; }

.ov[data-style="comic"] { --title: "Titan One"; --body: "Gabarito"; --wide: 1.12; font-weight: 600; }
.ov[data-style="comic"] :is(.ov-panel, .ov-sheet) { border: 5px solid var(--ov-text); border-radius: 10px 18px 9px 15px; box-shadow: 8px 8px 0 var(--ov-text); }
.ov[data-style="comic"] .ov-panel::before { content: ""; position: absolute; inset: 0; background: radial-gradient(circle, var(--ov-primary) 0 32%, transparent 35%) 0 0 / 14px 14px; mask: linear-gradient(300deg, #000, transparent 17%); }
.ov[data-style="comic"] progress { border: 4px solid var(--ov-text); border-radius: 99px; }
.ov[data-style="comic"].ov-starting-soon { background: repeating-conic-gradient(from 4deg at 50% 54%, var(--ov-primary) 0 8deg, var(--ov-background) 8deg 16deg); }
.ov[data-style="comic"] .ov-art { border: 4px solid var(--ov-text); border-radius: 50%; }

.ov[data-style="arcade"] { --title: "Jersey 10"; --body: "Jersey 10"; --wide: 0.78; --title-size: 1.3; --body-size: 1.3; line-height: 1; }
.ov[data-style="arcade"] .ov-panel { background: var(--ov-text); clip-path: ${CUT}; }
.ov[data-style="arcade"] .ov-panel::before { content: ""; position: absolute; inset: 5px; background: linear-gradient(var(--ov-primary) 0 0) 0 100% / 100% 5px no-repeat var(--ov-surface); clip-path: ${CUT}; }
.ov[data-style="arcade"] progress { border: 4px solid var(--ov-text); }
.ov[data-style="arcade"] progress::-webkit-progress-value { background: repeating-linear-gradient(90deg, var(--ov-accent) 0 12px, transparent 12px 16px); }
.ov[data-style="arcade"] progress::-moz-progress-bar { background: repeating-linear-gradient(90deg, var(--ov-accent) 0 12px, transparent 12px 16px); }
.ov[data-style="arcade"].ov-starting-soon { background: conic-gradient(var(--ov-primary) 25%, var(--ov-surface) 0 50%, var(--ov-primary) 0 75%, var(--ov-surface) 0) 0 100% / 96px 96px repeat-x, linear-gradient(var(--ov-text) 0 0) 0 calc(100% - 96px) / 100% 8px no-repeat, conic-gradient(from 270deg at 8px 8px, var(--ov-accent) 25%, transparent 0) 70px 90px / 530px 370px, conic-gradient(from 270deg at 5px 5px, var(--ov-text) 25%, transparent 0) 410px 40px / 470px 290px, var(--ov-background); }
.ov[data-style="arcade"] .ov-headline { font-size: 17cqmin; text-shadow: 0.045em 0.045em 0 var(--ov-primary); }

.ov[data-style="scrapbook"] { --title: "Caveat Brush"; --body: "Special Elite"; --wide: 0.86; --title-size: 1.16; --body-size: 0.92; }
.ov[data-style="scrapbook"] :is(.ov-panel, .ov-sheet) { background: none; filter: drop-shadow(0 5px 5px rgb(0 0 0 / 0.38)); overflow: visible; }
.ov[data-style="scrapbook"] :is(.ov-panel, .ov-sheet)::before { content: ""; position: absolute; inset: 0; background: var(--ov-surface); clip-path: polygon(0 1%, 9% 0, 31% 1.5%, 58% 0, 83% 1.5%, 100% 0, 99.5% 34%, 100% 71%, 99.4% 96%, 96% 99%, 93% 95%, 88% 99%, 84% 96%, 79% 100%, 73% 96.5%, 68% 99%, 62% 95.5%, 57% 98.6%, 51% 96%, 46% 100%, 40% 96.4%, 35% 98.8%, 29% 95.8%, 24% 99.4%, 18% 96%, 13% 99.6%, 8% 96%, 4% 98.8%, 0 96%, 0.5% 62%, 0 30%); }
.ov[data-style="scrapbook"] :is(.ov-panel, .ov-sheet)::after { content: ""; position: absolute; inset-block-start: -11px; inset-inline-start: calc(50% - 52px); inline-size: 104px; block-size: 27px; rotate: -2.5deg; background: repeating-linear-gradient(90deg, rgb(255 255 255 / 0.16) 0 2px, transparent 2px 7px) color-mix(in srgb, var(--ov-primary) 78%, transparent); }
.ov[data-style="scrapbook"].ov-now-playing .ov-panel::after { inset-inline-start: 72%; }
.ov[data-style="scrapbook"] progress { border: 3px solid var(--ov-text); border-radius: 13px 9px 15px 7px / 9px 14px 8px 12px; background: none; }
.ov[data-style="scrapbook"] progress::-webkit-progress-value { background: repeating-linear-gradient(115deg, var(--ov-accent) 0 3px, transparent 3px 7px); }
.ov[data-style="scrapbook"] .ov-art { rotate: -4deg; border: 5px solid #fff; border-block-end-width: 12px; box-shadow: 0 2px 5px rgb(0 0 0 / 0.35); }
.ov[data-style="scrapbook"].ov-starting-soon { background: radial-gradient(circle, transparent 45%, rgb(0 0 0 / 0.3)), var(--ov-background); }
.ov[data-style="scrapbook"] .ov-sheet { rotate: -1.4deg; }
.ov[data-style="scrapbook"] .ov-headline { font-size: 15cqmin; }

.ov[data-style="film"] { --title: "Gloock"; --body: "Fraunces"; --wide: 1; }
.ov[data-style="film"] .ov-panel { background: linear-gradient(90deg, var(--ov-surface) 86%, transparent); padding-inline-end: 14%; }
.ov[data-style="film"] :is(.ov-clock-label, .ov-song-artist, .ov-subtext) { font-style: italic; }
.ov[data-style="film"] progress { block-size: 5px; }
.ov[data-style="film"].ov-starting-soon { background: linear-gradient(var(--ov-surface) 0 0) 0 0 / 100% 11% no-repeat, linear-gradient(var(--ov-surface) 0 0) 0 100% / 100% 11% no-repeat, radial-gradient(ellipse at 100% 88%, var(--ov-primary), transparent 42%), var(--ov-background); }
.ov[data-style="film"] .ov-countdown { font-size: 6cqmin; }

.ov[data-style="deco"] { --title: "Limelight"; --body: "Gabarito"; --wide: 1.08; }
.ov[data-style="deco"] :is(.ov-panel, .ov-sheet) { border: 3px solid var(--ov-accent); outline: 1px solid var(--ov-accent); outline-offset: -10px; }
.ov[data-style="deco"] .ov-panel { padding-inline: 32px; }
.ov[data-style="deco"] progress { border: 2px solid var(--ov-accent); }
.ov[data-style="deco"] progress::-webkit-progress-value { background: var(--ov-accent); }
.ov[data-style="deco"] progress::-moz-progress-bar { background: var(--ov-accent); }
.ov[data-style="deco"].ov-starting-soon { background: repeating-conic-gradient(from -90deg at 50% 100%, var(--ov-accent) 0 0.5deg, var(--ov-background) 0.5deg 5deg, var(--ov-surface) 5deg 5.5deg, var(--ov-background) 5.5deg 10deg); }
`;

export const OVERLAY_CSS = `.ov {
  box-sizing: border-box;
  inline-size: 100%;
  block-size: 100%;
  position: relative;
  overflow: hidden;
  container-type: size;
  display: grid;
  padding: 14px;
  color: var(--ov-text);
  font-family: var(--body), sans-serif;
  line-height: 1.2;
  text-align: start;
  letter-spacing: normal;
}
.ov *, .ov *::before, .ov *::after { box-sizing: border-box; margin: 0; }
.ov [hidden] { display: none; }
.ov svg { fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; flex-shrink: 0; }
.ov-panel { position: relative; isolation: isolate; inline-size: 100%; block-size: 100%; min-inline-size: 0; min-block-size: 0; overflow: hidden; padding: 12px 24px; background: var(--ov-surface); }
.ov-panel::before, .ov-sheet::before { z-index: -1; }
.ov :is(.ov-clock-time, .ov-goal-title, .ov-goal-count, .ov-song-title, .ov-headline, .ov-countdown) { font-family: var(--title), sans-serif; font-weight: 400; }

.ov-clock .ov-panel { display: grid; align-content: center; justify-items: center; gap: 4px; }
.ov-clock-label { max-inline-size: 100%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: var(--ov-accent); font-size: calc(20px * var(--body-size, 1)); }
.ov-clock-time { font-size: min(var(--ov-size, 64px), calc(370px / var(--ov-chars, 3.4) / var(--wide, 1))); line-height: 1; font-variant-numeric: tabular-nums; white-space: nowrap; }

.ov-goal .ov-panel { display: grid; align-content: center; gap: 12px; }
.ov-row { display: flex; justify-content: space-between; align-items: baseline; gap: 14px; }
.ov-goal-title { min-inline-size: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: calc(24px * var(--title-size, 1)); }
.ov-goal-count { white-space: nowrap; font-size: calc(20px * var(--title-size, 1)); font-variant-numeric: tabular-nums; }
.ov progress { appearance: none; inline-size: 100%; block-size: 22px; border: 0; overflow: hidden; background: color-mix(in srgb, var(--ov-text) 18%, var(--ov-surface)); }
.ov progress::-webkit-progress-bar { background: none; }
.ov progress::-webkit-progress-value { background: var(--ov-primary); }
.ov progress::-moz-progress-bar { background: var(--ov-primary); }

.ov-now-playing .ov-panel { display: flex; align-items: center; gap: 16px; padding-block: 8px; }
.ov-art { inline-size: 70px; block-size: 70px; display: grid; place-items: center; overflow: hidden; flex-shrink: 0; background: var(--ov-text); color: var(--ov-surface); }
.ov-art img { inline-size: 100%; block-size: 100%; object-fit: cover; }
.ov-song { flex: 1; min-inline-size: 0; display: grid; gap: 3px; }
.ov-song-title, .ov-song-artist { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.ov-song-title { font-size: calc(23px * var(--title-size, 1)); line-height: 1.15; }
.ov-song-artist { font-size: calc(18px * var(--body-size, 1)); }
.ov.ov-now-playing .ov-song progress { block-size: 8px; margin-block-start: 3px; border-width: 1px; }

.ov-starting-soon { align-content: center; justify-items: center; text-align: center; padding: 8cqmin; }
.ov-sheet { position: relative; isolation: isolate; display: grid; gap: 2.5cqmin; justify-items: inherit; max-inline-size: 100%; }
.ov:is([data-style="comic"], [data-style="scrapbook"], [data-style="deco"]) .ov-sheet { padding: 7cqmin 10cqmin 8cqmin; background: var(--ov-surface); }
.ov-headline { max-inline-size: 100%; font-size: 11cqmin; line-height: 1; overflow-wrap: anywhere; }
.ov-subtext { max-inline-size: 100%; font-size: calc(5cqmin * var(--body-size, 1)); overflow-wrap: anywhere; }
.ov-countdown { font-size: 12cqmin; line-height: 1; font-variant-numeric: tabular-nums; color: var(--ov-accent); }

@media (forced-colors: active) {
  .ov progress { border: 1px solid CanvasText; }
}
${STYLE_CSS}`;

/** The exported page's script: settings and live Streamerz events in, renderOverlay out. */
// Copied into the package with Function#toString: must stay self-contained.
export function bootOverlay(kind, icons, render) {
  const root = document.getElementById("root");
  const style = document.documentElement.style;
  const data = {};
  let settings = streamerz.settings || {};
  const paint = () => {
    const vars = render(root, kind, settings, data, icons);
    for (const name of Object.keys(vars)) style.setProperty(name, vars[name]);
  };
  let minutes;
  streamerz.onSettings((next) => {
    settings = next;
    for (const role of ["Primary", "Accent", "Background", "Surface", "Text"]) {
      const color = next["palette" + role];
      if (/^#[\da-f]{6}([\da-f]{2})?$/i.test(color)) style.setProperty("--ov-" + role.toLowerCase(), color);
    }
    if (kind === "starting-soon" && minutes !== next.minutes) {
      minutes = next.minutes;
      data.remaining = Math.max(1, Number(minutes) || 5) * 60;
    }
    paint();
  });

  if (kind === "clock") setInterval(paint, 1000);

  if (kind === "starting-soon") {
    const ticking = setInterval(() => {
      data.remaining = Math.max(0, data.remaining - 1);
      paint();
      if (!data.remaining) clearInterval(ticking);
    }, 1000);
  }

  if (kind === "now-playing" && streamerz.song) {
    let song = null;
    const show = () => {
      data.title = song?.title;
      data.artist = song?.artist;
      data.cover = song?.cover;
      data.progress = song?.durationMs ? Math.min(1, streamerz.position(song) / song.durationMs) : 0;
      paint();
    };
    let timer = 0;
    streamerz.song((next) => {
      song = next?.title ? next : null;
      clearInterval(timer);
      if (song?.playing) timer = setInterval(show, 1000);
      show();
    });
  }
}
