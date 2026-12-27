import assert from "node:assert/strict";
import test from "node:test";
import { build, MODELS } from "../src/lib/field-models.js";

const MANY = 8192, WALL = 4;
function made(name, day) {
  let seed = 7;
  const points = [];
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const lean = build(name, { many: MANY, wall: WALL, wide: 1.6, size: 0.8, day, random, put: (i, x, y, z, kind, rgb, alpha) => points.push([i, x, y, z, kind, ...rgb, alpha]) });
  return { points, lean };
}

for (const name of Object.keys(MODELS)) {
  test(`the ${name} gives every particle a place and a colour`, () => {
    for (const day of [false, true]) {
      const { points, lean } = made(name, day);
      assert.equal(points.length, MANY - MANY / WALL);
      assert.ok(points.every((one) => one.every(Number.isFinite)), "a number for everything");
      assert.ok(points.every(([i]) => i % WALL), "the wall keeps its own");
      assert.ok(points.every((one) => one.slice(5).every((part) => part >= 0 && part <= 255)), "colours that exist");
      // The kinds of movement field.js knows: from 1, what stands still, to 11, the track.
      assert.ok(points.every(([, , , , kind]) => kind >= 1 && kind < 12), "a movement for each");
      // Most of it is inside its own square, or it wouldn't fit between the words above and below.
      const inside = points.filter(([, , y]) => Math.abs(y) <= 0.8 * 1.15).length;
      assert.ok(inside / points.length > 0.9, `${inside} of ${points.length} are in sight`);
      assert.ok(Number.isFinite(lean.yaw + lean.pitch));
    }
  });
}
