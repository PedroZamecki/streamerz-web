import assert from "node:assert/strict";
import test from "node:test";
import { between } from "../src/lib/field-scroll.js";

const row = [400, 1400, 4400];

test("a shape is whole while it is the one being looked at", () => {
  assert.deepEqual(between(row, 0, 1000), [0, 0, 0]);
  for (const middle of [400, 700]) assert.deepEqual(between(row, middle, 1000), [0, 1, 0]);
  for (const middle of [1100, 1399]) assert.deepEqual(between(row, middle, 1000), [0, 1, 1]);
  for (const middle of [1400, 1700]) assert.deepEqual(between(row, middle, 1000), [1, 2, 0]);
  assert.deepEqual(between(row, 4400, 1000), [2, 2, 0]);
  assert.deepEqual(between(row, 9000, 1000), [2, 2, 0]);
});

test("the scroll flies the particles, as far and as fast as it goes", () => {
  let last = 0;
  for (let middle = 400; middle < 1400; middle += 10) {
    const [from, to, part] = between(row, middle, 1000);
    assert.deepEqual([from, to], [0, 1]);
    assert.ok(part >= last && part - last < 0.05);
    last = part;
  }
  assert.equal(between(row, 900, 1000)[2], 0.5);
  // With a lot of page between two shapes, they fly halfway, where it is covered.
  assert.equal(between(row, 2600, 1000)[2], 0);
  assert.equal(between(row, 3200, 1000)[2], 1);
});

test("one shape, or none before the first, needs no flight", () => {
  assert.deepEqual(between([300], 0, 800), [0, 0, 0]);
  assert.deepEqual(between([300], 900, 800), [0, 0, 0]);
  assert.deepEqual(between([300, 300], 300, 800), [1, 1, 0]);
});
