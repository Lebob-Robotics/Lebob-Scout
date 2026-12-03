import { expect, test } from "vitest";
import { CARRY_GROWTH, carryOpr } from "./opr";
import { work, type Read } from "./work";
import type { Game } from "./scouted";

const game = (i: number, red: [number, number], blue: [number, number], redScore: number, blueScore: number): Game => ({
  matchUuid: `m${i}`, level: "qual", number: i, time: `2026-11-15T0${i}:00:00Z`, red, blue, redScore, blueScore,
});
// An earlier event the four teams played, so each carries an OPR in.
const earlier = [{ code: "AUOLD", games: [game(1, [1, 2], [3, 4], 60, 40), game(2, [1, 3], [2, 4], 50, 50), game(3, [1, 4], [2, 3], 70, 30)] }];
const roster = [1, 2, 3, 4].map((n) => ({ teamNumber: n, name: `Team ${n}` }));
const empty: Read = { ratings: [], projections: [], games: [], earlier: [], roster: [] };

test("an event with no matches shows its team list, each with the OPR carried from its earlier event", () => {
  const { model } = work({ ...empty, earlier, roster }, null);
  expect(model.teams.map((t) => t.teamNumber)).toEqual([1, 2, 3, 4]);
  expect(model.teams.map((t) => t.teamName)).toEqual(["Team 1", "Team 2", "Team 3", "Team 4"]);
  expect(model.teams.every((t) => t.opr != null && t.oprSe != null)).toBe(true);
  expect(model.teams[0].opr!).toBeGreaterThan(model.teams[3].opr!);
  expect(model.forecasts).toEqual([]);
});

test("before the first match, every team with a carried figure or an OPR has a strength and every match a forecast", () => {
  const games: Game[] = [{ ...game(1, [1, 2], [3, 4], 0, 0), redScore: null, blueScore: null }, { ...game(2, [1, 9], [2, 3], 0, 0), redScore: null, blueScore: null }];
  const carried = new Map([[1, { points: 80, low: 70, high: 90, matches: 2, code: "AUPEQ", name: "WA Qualifier", replay: false }]]);
  const { model, st } = work({ ...empty, earlier, games }, null, carried);
  expect(st.get(1)!.mean).toBeCloseTo(80 * CARRY_GROWTH, 9);
  expect(st.get(1)).toMatchObject({ source: "carried", from: "WA Qualifier" });
  // The OPR a team starts from is its OPR at the earlier event grown by CARRY_GROWTH; `starts` keeps it as it was.
  const was = carryOpr(earlier.map((e) => ({ code: e.code, games: e.games.map((g) => ({ label: "", red: g.red, blue: g.blue, redScore: g.redScore!, blueScore: g.blueScore! })) })));
  expect(model.starts.get(2)!.opr).toBeCloseTo(was.get(2)!.opr, 9);
  expect(model.teams.find((t) => t.teamNumber === 2)!.opr!).toBeCloseTo(was.get(2)!.opr * CARRY_GROWTH, 1);
  expect([2, 3, 4].map((t) => st.get(t)!.source)).toEqual(["opr", "opr", "opr"]);
  expect(st.get(2)!.mean).toBeCloseTo(model.teams.find((t) => t.teamNumber === 2)!.opr!, 1);
  const [q1, q2] = model.forecasts;
  expect(q1.redScore).not.toBeNull();
  expect(q1).toMatchObject({ officialRed: true, redLean: "1 from WA Qualifier, 2 by OPR", blueLean: "3 by OPR, 4 by OPR", missing: [] });
  // Team 9 has no earlier event and no scouting: nothing to forecast its match from.
  expect(q2).toMatchObject({ redScore: null, missing: [9] });
});

test("a team on the list with no earlier event has no OPR, and no list and no matches means no teams", () => {
  const { model } = work({ ...empty, earlier, roster: [...roster, { teamNumber: 9, name: "New" }] }, null);
  expect(model.teams.find((t) => t.teamNumber === 9)).toMatchObject({ teamName: "New", opr: null });
  expect(work(empty, null).model.teams).toEqual([]);
});
