// The exported overlays' stylesheet, linked by the Studio so its preview draws the same thing.
import { OVERLAY_CSS } from "../lib/overlay-runtime.js";

export const GET = () => new Response(OVERLAY_CSS, { headers: { "content-type": "text/css; charset=utf-8" } });
