// Starts the particles of a page. Building them takes a moment: the page's own words are on screen first.
import { startField } from "./field.js";

const canvas = document.getElementById("field");
if (canvas) requestAnimationFrame(() => setTimeout(() => startField(canvas)));
