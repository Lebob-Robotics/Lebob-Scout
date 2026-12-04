// A team's autos for the Auto paths card: grouped into routines (each one's runs averaged, then straightened), or
// every path as drawn.
// Points are the scout app's: 0 to 100 across the grid area, red's wall on the left, as stored (see autoPath.ts).
import { rdp, splitPath } from "../shared/autoPath";
import { CURRENT_FIELD_KEY, FIELDS, flipSquare, isSquare, squareName } from "../shared/field";

export type Pt = [number, number];
export type Shot = { square: string; count: number };
export type AutoPath = { label: string; alliance: string; points: string; shots?: Shot[] };
// One auto, or several merged: `labels` names its matches; `lines` are drive paths, `dots` the spots a scout marked.
export type Auto = { labels: string[]; alliance: "red" | "blue"; lines: Pt[][]; dots: Pt[]; shots: Shot[] };

// Two autos are the same routine when their resampled points are this far apart on average, or less (0 to 100
// units; a grid square is 16.7, so about half a square). Tuned on the dev data: the same route run twice sits about 2
// apart, a different start or route 20 or more.
export const SAME_AUTO = 8;
// Straightening: a point this far or less off the straight line between its neighbours is dropped, so a wobbly drawn
// line becomes a few straight legs (about a third of a grid square).
export const STRAIGHTEN = 5;
// Each corner between two legs is cut back this far along both and rounded, or half a leg when the leg is short.
export const CORNER = 3;
// Light colours that read on the dark field picture: one per auto as drawn, cycle route or line.
export const PATH_COLOURS = ["#fde68a", "#a5f3fc", "#f9a8d4", "#bbf7d0", "#c4b5fd", "#fed7aa", "#e5e7eb"];
export const RESAMPLE = 24;

const FIELD = FIELDS[CURRENT_FIELD_KEY];
const side = (a: string): "red" | "blue" => (a === "blue" ? "blue" : "red");
// The field is the same turned a half-turn, so a blue auto turned that way is a red one.
export const turn = ([x, y]: Pt): Pt => [100 - x, 100 - y];
const shotsOf = (p: AutoPath) => (p.shots ?? []).filter((s) => isSquare(s.square, FIELD) && s.count > 0);

// An auto on the left-hand side, the side the strategy app shows a team on: a blue one turned a half-turn, its lines,
// marked spots and shooting squares with it. A red one is already there.
export function onOurSide(a: Auto): Auto {
  if (a.alliance !== "blue") return a;
  return {
    ...a, alliance: "red", lines: a.lines.map((l) => l.map(turn)), dots: a.dots.map(turn),
    shots: a.shots.map((s) => ({ ...s, square: flipSquare(s.square, FIELD) })),
  };
}

export function asDrawn(paths: AutoPath[]): Auto[] {
  return paths.map((p) => ({ labels: [p.label], alliance: side(p.alliance), ...splitPath(p.points), shots: shotsOf(p) }));
}

export const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// n points spread evenly along a path by distance travelled; a single point repeated; none for an empty path.
export function resample(pts: Pt[], n: number): Pt[] {
  if (!pts.length) return [];
  const legs = pts.slice(1).map((p, i) => dist(pts[i], p));
  const total = legs.reduce((a, b) => a + b, 0);
  if (total === 0) return Array.from({ length: n }, () => [...pts[0]] as Pt);
  const out: Pt[] = [];
  let leg = 0, before = 0;
  for (let k = 0; k < n; k++) {
    const want = (total * k) / (n - 1);
    while (leg < legs.length - 1 && before + legs[leg] < want) { before += legs[leg]; leg++; }
    const t = legs[leg] ? Math.min(1, (want - before) / legs[leg]) : 0;
    const [a, b] = [pts[leg], pts[leg + 1]];
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}

export const meanDistance = (a: Pt[], b: Pt[]) => a.reduce((s, p, i) => s + dist(p, b[i]), 0) / a.length;
export const averagePath = (paths: Pt[][]): Pt[] =>
  paths[0].map((_, i) => [paths.reduce((s, p) => s + p[i][0], 0) / paths.length, paths.reduce((s, p) => s + p[i][1], 0) / paths.length]);

// Chaikin's corner cutting: each round replaces every corner with two points a quarter of the way along, so the
// path reads as a smooth curve. The ends stay where they are.
export function chaikin(pts: Pt[], rounds = 2): Pt[] {
  let p = pts;
  for (let r = 0; r < rounds && p.length > 2; r++) {
    const next: Pt[] = [p[0]];
    for (let i = 0; i < p.length - 1; i++) {
      const [a, b] = [p[i], p[i + 1]];
      next.push([0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]], [0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]]);
    }
    next.push(p[p.length - 1]);
    p = next;
  }
  return p;
}

const r1 = (x: number) => Math.round(x * 10) / 10;

// A path as straight legs: only the points where it turns by more than `eps` stay.
export const straighten = (pts: Pt[], eps = STRAIGHTEN): Pt[] => rdp(pts, eps);

// Each corner of a path of straight legs replaced by a short curve (a quadratic through the corner, `steps` pieces),
// so the legs stay straight and the turns read as turns. The ends stay where they are.
export function roundCorners(pts: Pt[], radius = CORNER, steps = 4): Pt[] {
  if (pts.length < 3) return pts.slice();
  const out: Pt[] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]];
    const la = dist(a, b), lc = dist(b, c), r = Math.min(radius, la / 2, lc / 2);
    if (!(r > 0)) { out.push(b); continue; }
    const p: Pt = [b[0] + ((a[0] - b[0]) / la) * r, b[1] + ((a[1] - b[1]) / la) * r];
    const q: Pt = [b[0] + ((c[0] - b[0]) / lc) * r, b[1] + ((c[1] - b[1]) / lc) * r];
    for (let k = 0; k <= steps; k++) {
      const t = k / steps, u = 1 - t;
      out.push([u * u * p[0] + 2 * u * t * b[0] + t * t * q[0], u * u * p[1] + 2 * u * t * b[1] + t * t * q[1]]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

// One routine: autos that drove the same route. `labels` names its matches (each once), `runs` is how many autos it
// holds (two scouts in one match are two), `line` its runs averaged point by point and straightened (empty for autos
// scouted with no line), `shots` each square's pieces per run.
export type Routine = { labels: string[]; runs: number; line: Pt[]; shots: Shot[] };

// A team's autos as routines, most-used first. Every auto is turned to the left-hand side first, its drawn lines
// joined into one and resampled. An auto joins the routine whose average line is nearest, when that is within
// SAME_AUTO; otherwise it starts a new one. Autos with shots but no line make one last routine with no line.
export function routines(paths: AutoPath[], n = RESAMPLE): Routine[] {
  type Group = { autos: Auto[]; lines: Pt[][] };
  const groups: Group[] = [], bare: Auto[] = [];
  asDrawn(paths).map(onOurSide).forEach((a) => {
    const joined = a.lines.flat();
    if (joined.length < 2) { if (a.shots.length) bare.push(a); return; }
    const line = resample(joined, n);
    let best: Group | null = null, near = Infinity;
    groups.forEach((g) => { const d = meanDistance(line, averagePath(g.lines)); if (d < near) { near = d; best = g; } });
    const home: Group = best && near <= SAME_AUTO ? best : (groups.push({ autos: [], lines: [] }), groups[groups.length - 1]);
    home.autos.push(a);
    home.lines.push(line);
  });
  const routine = (autos: Auto[], line: Pt[]): Routine => {
    const total = new Map<string, number>();
    autos.forEach((a) => a.shots.forEach((s) => total.set(s.square, (total.get(s.square) ?? 0) + s.count)));
    return {
      labels: [...new Set(autos.map((a) => a.labels[0]))], runs: autos.length, line: line.map(([x, y]): Pt => [r1(x), r1(y)]),
      shots: [...total].sort(([a], [b]) => a.localeCompare(b)).map(([square, c]) => ({ square, count: r1(c / autos.length) })),
    };
  };
  const out = groups.map((g) => routine(g.autos, roundCorners(straighten(averagePath(g.lines))))).sort((a, b) => b.runs - a.runs);
  return bare.length ? [...out, routine(bare, [])] : out;
}

// A routine's caption: its matches, then how many of the team's autos it holds ("Q3, Q7, Q12: 3 of 5").
export const routineCaption = (r: Routine, total: number) => `${r.labels.join(", ")}: ${r.runs} of ${total}`;

// Where each auto's shots are marked: at the square's centre, autos sharing a square set side by side, each sized by
// its count.
export type ShotMark = { auto: number; square: string; count: number; x: number; y: number; r: number };
export function shotMarks(autos: Auto[]): ShotMark[] {
  const at = new Map<string, { auto: number; count: number }[]>();
  autos.forEach((a, i) => a.shots.forEach((s) => at.set(s.square, [...(at.get(s.square) ?? []), { auto: i, count: s.count }])));
  const w = 100 / FIELD.cols, h = 100 / FIELD.rows;
  const marks: ShotMark[] = [];
  for (let row = 0; row < FIELD.rows; row++) {
    for (let col = 0; col < FIELD.cols; col++) {
      const square = squareName(col, row);
      const here = at.get(square) ?? [];
      here.forEach((m, k) => marks.push({
        ...m, square, x: r1((col + 0.5) * w + (k - (here.length - 1) / 2) * 6), y: r1((row + 0.5) * h), r: r1(2.8 + 1.2 * Math.sqrt(m.count)),
      }));
    }
  }
  return marks;
}
