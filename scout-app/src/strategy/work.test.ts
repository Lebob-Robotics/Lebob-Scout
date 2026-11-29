import { expect, test } from "vitest";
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

test("a team on the list with no earlier event has no OPR, and no list and no matches means no teams", () => {
  const { model } = work({ ...empty, earlier, roster: [...roster, { teamNumber: 9, name: "New" }] }, null);
  expect(model.teams.find((t) => t.teamNumber === 9)).toMatchObject({ teamName: "New", opr: null });
  expect(work(empty, null).model.teams).toEqual([]);
});
