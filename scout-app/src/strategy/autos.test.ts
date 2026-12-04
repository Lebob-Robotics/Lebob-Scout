import { expect, test } from "vitest";
import {
  RESAMPLE, SAME_AUTO, STRAIGHTEN, asDrawn, chaikin, meanDistance, onOurSide, resample, roundCorners, routineCaption, routines, shotMarks, straighten, turn,
  type AutoPath, type Pt,
} from "./autos";

const path = (label: string, alliance: string, points: string, shots?: AutoPath["shots"]): AutoPath => ({ label, alliance, points, ...(shots ? { shots } : {}) });

test("resample spreads points evenly by distance, keeping both ends", () => {
  expect(resample([[0, 0], [10, 0], [10, 10]], 5)).toEqual([[0, 0], [5, 0], [10, 0], [10, 5], [10, 10]]);
  expect(resample([[3, 4]], 3)).toEqual([[3, 4], [3, 4], [3, 4]]);
  expect(resample([[0, 0], [0, 0], [4, 0]], 3)).toEqual([[0, 0], [2, 0], [4, 0]]);
  expect(resample([], 4)).toEqual([]);
});

test("chaikin rounds the corners and keeps the ends", () => {
  const out = chaikin([[0, 0], [10, 0], [10, 10]], 1);
  expect(out).toEqual([[0, 0], [2.5, 0], [7.5, 0], [10, 2.5], [10, 7.5], [10, 10]]);
  expect(chaikin([[0, 0], [5, 5]], 3)).toEqual([[0, 0], [5, 5]]);
});

test("turn is the field's half-turn: a blue auto in red's frame", () => {
  expect(turn([4, 26])).toEqual([96, 74]);
  expect(meanDistance([[0, 0], [0, 10]], [[3, 4], [3, 14]])).toBe(5);
});

test("the dev data: the same route run on both sides is close, a different start is far", () => {
  const line = (p: string, blue = false) => resample(asDrawn([path("", "red", p)])[0].lines.flat().map((q) => (blue ? turn(q) : q)), 24);
  const same = meanDistance(line("4,22 16,26 30,38 40,46"), line("96,74 84,70 70,60 62,52", true));
  const other = meanDistance(line("6,40 22,42 40,50 52,54"), line("94,30 80,36 66,46 58,52", true));
  expect(same).toBeLessThan(SAME_AUTO);
  expect(other).toBeGreaterThan(SAME_AUTO * 2);
});

test("straighten drops the wobble and keeps the turns", () => {
  expect(straighten([[0, 0], [10, 2], [20, -2], [30, 0], [32, 15], [30, 30]])).toEqual([[0, 0], [30, 0], [30, 30]]);
  // A bend smaller than the strength is no turn at all; a larger one stays.
  expect(straighten([[0, 0], [10, STRAIGHTEN - 1], [20, 0]])).toEqual([[0, 0], [20, 0]]);
  expect(straighten([[0, 0], [10, STRAIGHTEN + 1], [20, 0]])).toEqual([[0, 0], [10, STRAIGHTEN + 1], [20, 0]]);
  expect(straighten([[3, 4], [5, 6]])).toEqual([[3, 4], [5, 6]]);
});

test("roundCorners curves each corner a little, keeps the legs and the ends, and never cuts past half a short leg", () => {
  expect(roundCorners([[0, 0], [10, 0], [10, 10]], 2, 2)).toEqual([[0, 0], [8, 0], [9.5, 0.5], [10, 2], [10, 10]]);
  expect(roundCorners([[0, 0], [2, 0], [2, 2]], 3, 1)).toEqual([[0, 0], [1, 0], [2, 1], [2, 2]]);
  expect(roundCorners([[0, 0], [5, 5]])).toEqual([[0, 0], [5, 5]]);
});

const five = [
  path("Q4", "red", "6,70 30,80 50,90"),
  path("Q1", "red", "4,22 16,26 30,38 40,46|38,44", [{ square: "C3", count: 2 }]),
  path("Q2", "blue", "96,74 84,70 70,60 62,52", [{ square: "D4", count: 1 }]), // the same route on the other side; D4 turned is C3
  path("Q3", "red", "6,24 18,28 32,40 42,46", [{ square: "C3", count: 3 }, { square: "B2", count: 1 }]),
  path("Q5", "blue", "", [{ square: "E5", count: 1 }]), // shots only; E5 turned is B2
];

test("routines groups autos that drove the same route, most-used first, with autos that have no line last", () => {
  const all = routines(five);
  expect(all.map((r) => [r.labels, r.runs])).toEqual([[["Q1", "Q2", "Q3"], 3], [["Q4"], 1], [["Q5"], 1]]);
  // Each square's pieces per run: C3 2 + 1 + 3 over three runs, B2 1 over three.
  expect(all[0].shots).toEqual([{ square: "B2", count: 0.3 }, { square: "C3", count: 2 }]);
  expect(all[1].shots).toEqual([]);
  expect([all[2].line, all[2].shots]).toEqual([[], [{ square: "B2", count: 1 }]]);
  expect(all.map((r) => routineCaption(r, five.length))).toEqual(["Q1, Q2, Q3: 3 of 5", "Q4: 1 of 5", "Q5: 1 of 5"]);
});

test("a routine's line is its runs averaged on the left-hand side, then straightened", () => {
  const [main, other] = routines(five);
  // The three runs start at (4,22), (4,26) once turned, and (6,24): their average.
  expect(main.line[0]).toEqual([4.7, 24]);
  expect(main.line[main.line.length - 1]).toEqual([40, 46.7]);
  expect(main.line.every(([x]) => x < 50)).toBe(true);
  // Straight legs with rounded corners: far fewer points than the 24 it was averaged at, and none of them far from
  // the plain average.
  expect(main.line.length).toBeLessThan(RESAMPLE);
  // One run alone is straightened too: Q4's shallow bend is under the strength, so it is one straight leg.
  expect(other.line).toEqual([[6, 70], [50, 90]]);
});

test("two scouts in one match are two runs of one routine, named once", () => {
  const [one, ...rest] = routines([path("Q1", "red", "6,40 22,42 40,50 52,54"), path("Q1", "red", "5,42 20,44 38,51 50,56")]);
  expect(rest).toEqual([]);
  expect([one.labels, one.runs, routineCaption(one, 2)]).toEqual([["Q1"], 2, "Q1: 2 of 2"]);
  expect(routines([])).toEqual([]);
  expect(routines([path("Q1", "red", "")])).toEqual([]);
});

test("asDrawn keeps every path, its spots and only real shots", () => {
  const [a] = asDrawn([path("Q1", "red", "4,22 16,26|38,44", [{ square: "C3", count: 2 }, { square: "Z9", count: 1 }, { square: "A1", count: 0 }])]);
  expect(a).toEqual({ labels: ["Q1"], alliance: "red", lines: [[[4, 22], [16, 26]]], dots: [[38, 44]], shots: [{ square: "C3", count: 2 }] });
});

test("shotMarks sits on the square's centre, side by side when autos share it, larger for more", () => {
  const auto = (shots: { square: string; count: number }[]) => ({ labels: [""], alliance: "red" as const, lines: [] as Pt[][], dots: [] as Pt[], shots });
  const marks = shotMarks([auto([{ square: "A1", count: 1 }, { square: "C3", count: 4 }]), auto([{ square: "C3", count: 1 }])]);
  expect(marks.map((m) => [m.auto, m.square, m.x, m.y])).toEqual([[0, "A1", 8.3, 8.3], [0, "C3", 38.7, 41.7], [1, "C3", 44.7, 41.7]]);
  expect(marks[1].r).toBeGreaterThan(marks[0].r);
});

test("onOurSide turns a blue auto to the left-hand side, shots and all, and leaves a red one", () => {
  const blue = { labels: ["Q1"], alliance: "blue" as const, lines: [[[90, 80], [70, 60]] as Pt[]], dots: [[60, 50] as Pt], shots: [{ square: "E4", count: 2 }] };
  expect(onOurSide(blue)).toEqual({ labels: ["Q1"], alliance: "red", lines: [[[10, 20], [30, 40]]], dots: [[40, 50]], shots: [{ square: "B3", count: 2 }] });
  const red = { ...blue, alliance: "red" as const };
  expect(onOurSide(red)).toBe(red);
});
