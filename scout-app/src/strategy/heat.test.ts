import { expect, test } from "vitest";
import { HEAT_STEP, heatSurface } from "./heat";

const grid = (cells: Record<string, number>) => (c: number, r: number) => cells[`${c},${r}`] ?? 0;
const at = (s: [number, number, number][], x: number, y: number) => s.find((p) => p[0] === x && p[1] === y)?.[2] ?? 0;

test("an empty map has no surface", () => {
  expect(heatSurface(() => 0, 6, 6)).toEqual([]);
});

test("a lone square peaks at its centre and fades to nothing a square away", () => {
  const s = heatSurface(grid({ "2,2": 8 }), 6, 6);
  expect(at(s, 2.5, 2.5)).toBe(1);
  expect(at(s, 3, 2.5)).toBeCloseTo(0.5);
  expect(at(s, 3.5, 2.5)).toBe(0);
  expect(at(s, 3, 3)).toBeCloseTo(0.25);
  s.forEach(([x, y]) => { expect(x * HEAT_STEP % 1).toBe(0); expect(y * HEAT_STEP % 1).toBe(0); });
});

test("two busy squares side by side read as one ridge, scaled to the busiest", () => {
  const s = heatSurface(grid({ "1,1": 4, "2,1": 2 }), 6, 6);
  expect(at(s, 1.5, 1.5)).toBe(1);
  expect(at(s, 2, 1.5)).toBeCloseTo(0.75);
  expect(at(s, 2.5, 1.5)).toBeCloseTo(0.5);
});

test("a corner square fades towards the wall, and a half field stops at its last row", () => {
  const s = heatSurface(grid({ "0,0": 1, "0,2": 1, "0,3": 9 }), 6, 3);
  expect(at(s, 0.5, 0.5)).toBe(1);
  expect(at(s, 0, 0.5)).toBeCloseTo(0.5);
  expect(at(s, 0.5, 3)).toBeCloseTo(0.5);
  expect(Math.max(...s.map((p) => p[1]))).toBe(3);
});
