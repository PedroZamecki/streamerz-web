// What field.js and field-worker.js agree on: particles in a row of the textures, and how many of them make the wall.
export const SIDE = 512;
export const WALL_EVERY = 4;
/** Bars of sound around the record. */
export const BARS = 64;
/** The wheels of the train: [x, radius] for the engine (4) and up to 4 wagons (8). */
export const AXLES = [
  [-0.62, 0.235], [-0.12, 0.235], [0.38, 0.235], [-1.06, 0.13],
  [0.87, 0.13], [1.39, 0.13],
  [1.85, 0.13], [2.37, 0.13],
  [2.83, 0.13], [3.35, 0.13],
  [3.81, 0.13], [4.33, 0.13],
];
