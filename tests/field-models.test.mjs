import assert from "node:assert/strict";
import test from "node:test";
import { build, MODELS } from "../src/lib/field-models.js";
import { AXLES } from "../src/lib/field-size.js";

const MANY = 8192, WALL = 4;
function made(name, day, wide = 1.6) {
  let seed = 7;
  const points = [];
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const lean = build(name, { many: MANY, wall: WALL, wide, size: 0.8, day, random, put: (i, x, y, z, kind, rgb, alpha) => points.push([i, x, y, z, kind, ...rgb, alpha]) });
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

test("every car and every wheel of the hype train has its own movement", () => {
  // Wide enough for the engine and all 4 wagons (12 axles total).
  const { points } = made("train", false, 2.8);
  const axles = new Set();
  const cars = new Set();
  for (const [, , , , kind] of points) {
    if (kind >= 7 && kind < 8) axles.add(Math.floor((kind - 7) * AXLES.length));
    if (kind >= 10 && kind < 11) cars.add(Math.floor((kind - 10) * 8));
  }
  assert.equal(AXLES.length, 12);
  for (let i = 0; i < AXLES.length; i += 1) {
    assert.ok(axles.has(i), `axle ${i} has spinning wheel points`);
  }
  for (let car = 0; car < 5; car += 1) {
    assert.ok(cars.has(car), `car ${car} has animated body points`);
  }
});
