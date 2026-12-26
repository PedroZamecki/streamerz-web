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

export { STYLE_CSS, fontFaces } from "./overlay-export.js";
