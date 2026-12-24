// The six looks a Studio design can have, the same ones the desktop's generator draws: what the panel is made
// of, the lettering and how an alert arrives. Every word sits on a flat color, so its contrast can be promised.

/** The files behind the lettering. They travel inside every exported package. */
export const STYLE_FONTS = [
  ["Bowlby One", "bowlby-one", "400"],
  ["Barlow Condensed", "barlow-condensed", "600"],
  ["Titan One", "titan-one", "400"],
  ["Gabarito", "gabarito", "400 900"],
  ["Jersey 10", "jersey-10", "400"],
  ["Caveat Brush", "caveat-brush", "400"],
  ["Special Elite", "special-elite", "400"],
  ["Gloock", "gloock", "400"],
  ["Fraunces", "fraunces", "400 900"],
  ["Limelight", "limelight", "400"],
];

export const STYLES = ["poster", "comic", "arcade", "scrapbook", "film", "deco"];

/** The styles whose waiting screen writes on a sheet; the others write on the background itself. */
export const SHEET_STYLES = ["comic", "scrapbook", "deco"];

export const fontFaces = (folder) => STYLE_FONTS.map(([name, file, weight]) =>
  `@font-face { font-family: "${name}"; font-weight: ${weight}; font-display: swap; src: url("${folder}${file}.woff2") format("woff2"); }`).join("\n");

const CUT = `polygon(0 10px, 5px 10px, 5px 5px, 10px 5px, 10px 0, calc(100% - 10px) 0, calc(100% - 10px) 5px, calc(100% - 5px) 5px, calc(100% - 5px) 10px, 100% 10px,
  100% calc(100% - 10px), calc(100% - 5px) calc(100% - 10px), calc(100% - 5px) calc(100% - 5px), calc(100% - 10px) calc(100% - 5px), calc(100% - 10px) 100%,
  10px 100%, 10px calc(100% - 5px), 5px calc(100% - 5px), 5px calc(100% - 10px), 0 calc(100% - 10px))`;

export const STYLE_CSS = `
.ov[data-style="poster"] { --title: "Bowlby One"; --body: "Barlow Condensed"; --wide: 1.32; --title-size: 0.8; font-weight: 600; }
.ov[data-style="poster"] :is(.ov-alert-name, .ov-song-title, .ov-nameplate) { inline-size: fit-content; max-inline-size: 100%; padding: 2px 12px 4px; background: var(--ov-text); color: var(--ov-surface); }
.ov[data-style="poster"] .ov-goal-title, .ov[data-style="poster"] .ov-headline { text-transform: uppercase; }
.ov[data-style="poster"] .ov-panel::before { content: ""; position: absolute; inset-block: 0; inset-inline-start: 0; inline-size: 12px; background: var(--ov-primary); }
.ov[data-style="poster"] .ov-line + .ov-line { border-block-start: 2px solid var(--ov-text); }
.ov[data-style="poster"] .ov-frame { box-shadow: -10px 10px 0 var(--ov-accent); }
.ov[data-style="poster"] .ov-nameplate::before { content: none; }
.ov[data-style="poster"].ov-starting-soon { align-content: end; justify-items: start; text-align: start; padding: 9cqmin; background: radial-gradient(circle at 84% 26%, var(--ov-surface) 0 17cqmin, transparent 17.2cqmin), linear-gradient(107deg, transparent 66%, var(--ov-primary) 66.05%) var(--ov-background); }
.ov[data-style="poster"] .ov-headline { max-inline-size: 11ch; font-size: 15cqmin; line-height: 0.92; }

.ov[data-style="comic"] { --title: "Titan One"; --body: "Gabarito"; --wide: 1.12; font-weight: 600; }
.ov[data-style="comic"] :is(.ov-panel, .ov-sheet) { border: 5px solid var(--ov-text); border-radius: 10px 18px 9px 15px; box-shadow: 8px 8px 0 var(--ov-text); }
.ov[data-style="comic"] .ov-panel::before { content: ""; position: absolute; inset: 0; background: radial-gradient(circle, var(--ov-primary) 0 32%, transparent 35%) 0 0 / 14px 14px; mask: linear-gradient(300deg, #000, transparent 17%); }
.ov[data-style="comic"] progress { border: 4px solid var(--ov-text); border-radius: 99px; }
.ov[data-style="comic"] .ov-frame { border-color: var(--ov-text); box-shadow: 8px 8px 0 var(--ov-text), inset 0 0 0 5px var(--ov-primary); }
.ov[data-style="comic"].ov-starting-soon { background: repeating-conic-gradient(from 4deg at 50% 54%, var(--ov-primary) 0 8deg, var(--ov-background) 8deg 16deg); }
.ov[data-style="comic"] .ov-art { border: 4px solid var(--ov-text); border-radius: 50%; }

.ov[data-style="arcade"] { --title: "Jersey 10"; --body: "Jersey 10"; --wide: 0.78; --title-size: 1.3; --body-size: 1.3; line-height: 1; }
.ov[data-style="arcade"] .ov-panel { background: var(--ov-text); clip-path: ${CUT}; }
.ov[data-style="arcade"] .ov-panel::before { content: ""; position: absolute; inset: 5px; background: linear-gradient(var(--ov-primary) 0 0) 0 100% / 100% 5px no-repeat var(--ov-surface); clip-path: ${CUT}; }
.ov[data-style="arcade"] progress { border: 4px solid var(--ov-text); }
.ov[data-style="arcade"] progress::-webkit-progress-value { background: repeating-linear-gradient(90deg, var(--ov-accent) 0 12px, transparent 12px 16px); }
.ov[data-style="arcade"] progress::-moz-progress-bar { background: repeating-linear-gradient(90deg, var(--ov-accent) 0 12px, transparent 12px 16px); }
.ov[data-style="arcade"] .ov-frame { border-color: var(--ov-text); border-radius: 0; box-shadow: inset 0 0 0 6px var(--ov-primary); }
.ov[data-style="arcade"].ov-starting-soon { background: conic-gradient(var(--ov-primary) 25%, var(--ov-surface) 0 50%, var(--ov-primary) 0 75%, var(--ov-surface) 0) 0 100% / 96px 96px repeat-x, linear-gradient(var(--ov-text) 0 0) 0 calc(100% - 96px) / 100% 8px no-repeat, conic-gradient(from 270deg at 8px 8px, var(--ov-accent) 25%, transparent 0) 70px 90px / 530px 370px, conic-gradient(from 270deg at 5px 5px, var(--ov-text) 25%, transparent 0) 410px 40px / 470px 290px, var(--ov-background); }
.ov[data-style="arcade"] .ov-headline { font-size: 17cqmin; text-shadow: 0.045em 0.045em 0 var(--ov-primary); }

.ov[data-style="scrapbook"] { --title: "Caveat Brush"; --body: "Special Elite"; --wide: 0.86; --title-size: 1.16; --body-size: 0.92; }
.ov[data-style="scrapbook"] :is(.ov-panel, .ov-sheet) { background: none; filter: drop-shadow(0 5px 5px rgb(0 0 0 / 0.38)); overflow: visible; }
.ov[data-style="scrapbook"] :is(.ov-panel, .ov-sheet)::before { content: ""; position: absolute; inset: 0; background: var(--ov-surface); clip-path: polygon(0 1%, 9% 0, 31% 1.5%, 58% 0, 83% 1.5%, 100% 0, 99.5% 34%, 100% 71%, 99.4% 96%, 96% 99%, 93% 95%, 88% 99%, 84% 96%, 79% 100%, 73% 96.5%, 68% 99%, 62% 95.5%, 57% 98.6%, 51% 96%, 46% 100%, 40% 96.4%, 35% 98.8%, 29% 95.8%, 24% 99.4%, 18% 96%, 13% 99.6%, 8% 96%, 4% 98.8%, 0 96%, 0.5% 62%, 0 30%); }
.ov[data-style="scrapbook"] :is(.ov-panel, .ov-sheet)::after { content: ""; position: absolute; inset-block-start: -11px; inset-inline-start: calc(50% - 52px); inline-size: 104px; block-size: 27px; rotate: -2.5deg; background: repeating-linear-gradient(90deg, rgb(255 255 255 / 0.16) 0 2px, transparent 2px 7px) color-mix(in srgb, var(--ov-primary) 78%, transparent); }
.ov[data-style="scrapbook"].ov-now-playing .ov-panel::after { inset-inline-start: 72%; }
.ov[data-style="scrapbook"] .ov-nameplate::after { inline-size: 54px; block-size: 18px; inset-inline-start: 65%; }
.ov[data-style="scrapbook"] progress { border: 3px solid var(--ov-text); border-radius: 13px 9px 15px 7px / 9px 14px 8px 12px; background: none; }
.ov[data-style="scrapbook"] progress::-webkit-progress-value { background: repeating-linear-gradient(115deg, var(--ov-accent) 0 3px, transparent 3px 7px); }
.ov[data-style="scrapbook"] .ov-frame { border-color: var(--ov-surface); box-shadow: 0 6px 12px rgb(0 0 0 / 0.45); }
.ov[data-style="scrapbook"] .ov-art { rotate: -4deg; border: 5px solid #fff; border-block-end-width: 12px; box-shadow: 0 2px 5px rgb(0 0 0 / 0.35); }
.ov[data-style="scrapbook"].ov-starting-soon { background: radial-gradient(circle, transparent 45%, rgb(0 0 0 / 0.3)), var(--ov-background); }
.ov[data-style="scrapbook"] .ov-sheet { rotate: -1.4deg; }
.ov[data-style="scrapbook"] .ov-headline { font-size: 15cqmin; }

.ov[data-style="film"] { --title: "Gloock"; --body: "Fraunces"; --wide: 1; }
.ov[data-style="film"] .ov-panel { background: linear-gradient(90deg, var(--ov-surface) 86%, transparent); padding-inline-end: 14%; }
.ov[data-style="film"] :is(.ov-clock-label, .ov-song-artist, .ov-alert-event, .ov-subtext) { font-style: italic; }
.ov[data-style="film"] progress { block-size: 5px; }
.ov[data-style="film"] .ov-frame { --edge: linear-gradient(var(--ov-text) 0 0); border-color: transparent; border-radius: 0; background: var(--edge) 0 0 / 56px 4px, var(--edge) 0 0 / 4px 56px, var(--edge) 100% 0 / 56px 4px, var(--edge) 100% 0 / 4px 56px, var(--edge) 0 100% / 56px 4px, var(--edge) 0 100% / 4px 56px, var(--edge) 100% 100% / 56px 4px, var(--edge) 100% 100% / 4px 56px; background-repeat: no-repeat; background-origin: border-box; }
.ov[data-style="film"].ov-starting-soon { background: linear-gradient(var(--ov-surface) 0 0) 0 0 / 100% 11% no-repeat, linear-gradient(var(--ov-surface) 0 0) 0 100% / 100% 11% no-repeat, radial-gradient(ellipse at 100% 88%, var(--ov-primary), transparent 42%), var(--ov-background); }
.ov[data-style="film"] .ov-countdown { font-size: 6cqmin; }

.ov[data-style="deco"] { --title: "Limelight"; --body: "Gabarito"; --wide: 1.08; }
.ov[data-style="deco"] :is(.ov-panel, .ov-sheet) { border: 3px solid var(--ov-accent); outline: 1px solid var(--ov-accent); outline-offset: -10px; }
.ov[data-style="deco"] .ov-panel { padding-inline: 32px; }
.ov[data-style="deco"] .ov-nameplate { inset-inline: auto; justify-self: center; inset-block-end: 4px; }
.ov[data-style="deco"] progress { border: 2px solid var(--ov-accent); }
.ov[data-style="deco"] progress::-webkit-progress-value { background: var(--ov-accent); }
.ov[data-style="deco"] progress::-moz-progress-bar { background: var(--ov-accent); }
.ov[data-style="deco"] .ov-line + .ov-line { border-block-start: 1px solid var(--ov-accent); }
.ov[data-style="deco"] .ov-frame { border-color: var(--ov-accent); box-shadow: inset 0 0 0 5px var(--ov-surface), inset 0 0 0 6px var(--ov-accent); }
.ov[data-style="deco"].ov-starting-soon { background: repeating-conic-gradient(from -90deg at 50% 100%, var(--ov-accent) 0 0.5deg, var(--ov-background) 0.5deg 5deg, var(--ov-surface) 5deg 5.5deg, var(--ov-background) 5.5deg 10deg); }

@media (prefers-reduced-motion: no-preference) {
  .ov[data-style="poster"] .ov-alert[data-new] { animation: ov-poster 0.42s cubic-bezier(0.1, 0.9, 0.2, 1) both; }
  .ov[data-style="comic"] .ov-alert[data-new] { animation: ov-comic 0.52s cubic-bezier(0.2, 1.7, 0.4, 1) both; }
  .ov[data-style="arcade"] .ov-alert[data-new] { animation: ov-arcade 0.42s steps(6) both; }
  .ov[data-style="scrapbook"] .ov-alert[data-new] { animation: ov-scrapbook 0.62s cubic-bezier(0.3, 1.5, 0.5, 1) both; }
  .ov[data-style="film"] .ov-alert[data-new] { animation: ov-film 1.1s ease both; }
  .ov[data-style="deco"] .ov-alert[data-new] { animation: ov-deco 0.64s cubic-bezier(0.2, 0.8, 0.2, 1) both; }
}
@keyframes ov-poster { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(-20px); } }
@keyframes ov-comic { from { opacity: 0; transform: scale(0.5) rotate(-7deg); } }
@keyframes ov-arcade { from { transform: translateY(-120%); } }
@keyframes ov-scrapbook { from { opacity: 0; transform: translateY(-60px) rotate(9deg) scale(1.15); } }
@keyframes ov-film { from { opacity: 0; letter-spacing: 0.12em; } }
@keyframes ov-deco { from { clip-path: inset(0 50%); } to { clip-path: inset(-4px); } }
`;
