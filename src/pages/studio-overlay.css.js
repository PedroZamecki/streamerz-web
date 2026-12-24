// The exported overlays' stylesheet, linked by the Studio so its preview draws the same thing.
import { OVERLAY_CSS } from "../lib/overlay-runtime.js";
import { fontFaces } from "../lib/overlay-styles.js";

export const GET = () => new Response(fontFaces("/studio-fonts/") + "\n" + OVERLAY_CSS, { headers: { "content-type": "text/css; charset=utf-8" } });
