// Which shapes the window is between, and how far along. The scroll itself flies the particles from one to the next, so
// they are as far as the page is at any speed, and a shape is whole for as long as it is the one being looked at.

/** Parts of the window's height: how far from its middle a shape stays whole, and the least and most a flight takes. */
const WHOLE = 0.36, SHORT = 0.26, LONG = 0.5;

/** `row` holds the middles of the shapes on the page, from the top. Returns [from, to, part], as places in the row. */
export function between(row, middle, tall) {
  let at = row.length - 1;
  while (at > 0 && row[at] > middle) at -= 1;
  if (at === row.length - 1 || row[at] > middle) return [at, at, 0];
  const gap = row[at + 1] - row[at];
  const flight = Math.min(tall * LONG, Math.max(tall * SHORT, gap - tall * WHOLE * 2), gap);
  return [at, at + 1, Math.min(1, Math.max(0, (middle - row[at] - gap / 2) / flight + 0.5))];
}
