// The heatmaps' surface, as Lebob Wrapped draws it (`surface` and `heat` in lebob-wrapped's site/wrapped.js), so the
// two read the same. Scouts tap a square, so each square has one figure, counted as sitting at its centre. Everywhere
// else is interpolated: a point's value is the weighted mean of the four square centres around it (bilinear), and
// nothing beyond the outer squares. So two busy squares side by side read as one ridge between them, and a lone
// square as a single peak. HeatField draws the samples as fine dots, blurs them and cuts the blur off at four levels,
// which leaves four smooth bands.

// Samples a square across, and the least share of the busiest square that is still drawn.
export const HEAT_STEP = 4;
const FLOOR = 0.02;

// The four bands: each is the blurred dots cut off at `cut` (a share of the busiest square) and drawn at `opacity`.
export const HEAT_BANDS = [
  { cut: 0.07, opacity: 0.2 },
  { cut: 0.2, opacity: 0.4 },
  { cut: 0.38, opacity: 0.65 },
  { cut: 0.6, opacity: 1 },
];
// The dot's radius and the blur, as shares of a square's width (6 and 5.5 on Wrapped's 40-wide tiles), and how
// sharply a band's edge is cut.
export const HEAT_DOT = 6 / 40;
export const HEAT_BLUR = 5.5 / 40;
export const HEAT_EDGE = 22;

// The surface sampled every 1/HEAT_STEP of a square over `cols` by `rows` squares: [x, y, value] with x and y in
// squares from the top-left corner and value 0 to 1 of the busiest square. `value(col, row)` is a square's figure.
export function heatSurface(value: (col: number, row: number) => number, cols: number, rows: number): [number, number, number][] {
  const at = (c: number, r: number) => (c < 0 || r < 0 || c >= cols || r >= rows ? 0 : Math.max(0, value(c, r)));
  let max = 0;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) max = Math.max(max, at(c, r));
  if (!(max > 0)) return [];
  const out: [number, number, number][] = [];
  for (let iy = 0; iy <= rows * HEAT_STEP; iy++) for (let ix = 0; ix <= cols * HEAT_STEP; ix++) {
    const gx = ix / HEAT_STEP - 0.5, gy = iy / HEAT_STEP - 0.5, c = Math.floor(gx), r = Math.floor(gy), fx = gx - c, fy = gy - r;
    const v = (at(c, r) * (1 - fx) + at(c + 1, r) * fx) * (1 - fy) + (at(c, r + 1) * (1 - fx) + at(c + 1, r + 1) * fx) * fy;
    if (v > max * FLOOR) out.push([ix / HEAT_STEP, iy / HEAT_STEP, v / max]);
  }
  return out;
}
