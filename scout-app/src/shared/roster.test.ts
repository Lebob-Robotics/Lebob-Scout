import { expect, test } from "vitest";
import { assigned, ROSTERS, scoutLine, scoutNames, scoutRows } from "./roster";
import { cellName } from "./teams";

const roster = ROSTERS.AUCMP;
const q = (matchNumber: number, played = false) => ({
  matchType: "qualification", matchNumber, label: `Q${matchNumber}`, played, matchUuid: "",
  cells: roster.matches[matchNumber].robots.map((teamNumber) => ({ teamNumber })),
});

test("the AUCMP roster covers all 63 qualification matches with four different scouts each", () => {
  expect(Object.keys(roster.matches)).toHaveLength(63);
  Object.values(roster.matches).forEach((m) => {
    expect(m.robots).toHaveLength(4);
    expect(new Set(m.scouts).size).toBe(4);
    m.scouts.forEach((s) => expect(roster.names[s]).toBeTruthy());
    if (m.double) { expect(m.robots).toContain(m.double[0]); expect(m.scouts).not.toContain(m.double[1]); }
  });
  expect(scoutNames(roster)).toEqual(["Leo", "Eason", "Henry", "Ethan", "Choon Kai", "Aahaan", "Subesh", "Chris", "Oliver", "Aaron"]);
});

test("assigned finds a robot's scout by team number, adds the double-up, and is empty outside the roster", () => {
  expect(assigned(roster, q(1), 29550)).toEqual(["Henry"]);
  expect(assigned(roster, q(3), 23636)).toEqual(["Henry", "Choon Kai"]);
  expect(assigned(roster, q(27), 15144)).toEqual(["Chris"]);
  expect(assigned(roster, q(42), 37615)).toEqual(["Leo"]);
  expect(assigned(roster, q(42), 29550)).toEqual(["Ethan"]);
  expect(assigned(roster, q(48), 26000)).toEqual(["Henry"]);
  expect(assigned(roster, q(1), 99999)).toEqual([]);
  expect(assigned(roster, { matchType: "playoff", matchNumber: 1 }, 29550)).toEqual([]);
  expect(assigned(roster, { matchType: "qualification", matchNumber: 64 }, 29550)).toEqual([]);
  expect(assigned(undefined, q(1), 29550)).toEqual([]);
  expect(scoutNames(undefined)).toEqual([]);
});

test("scoutRows keeps a scout's shifts and double-ups, and scoutLine counts them", () => {
  const rows = Object.keys(roster.matches).map((n) => q(Number(n), Number(n) <= 26));
  expect(scoutRows(roster, rows, "Choon Kai").map((r) => r.matchNumber).slice(0, 4)).toEqual([3, 7, 8, 9]);
  const leo = scoutRows(roster, rows, "Leo");
  expect(scoutLine(roster, rows, "Leo")).toBe(`Leo: ${leo.length} matches, ${leo.filter((r) => !r.played).length} still to play. Next: Q27.`);
  expect(scoutNames(roster, rows)).toEqual(["Leo", "Eason", "Henry", "Ethan", "Chris", "Oliver", "Aaron"]);
  expect(scoutNames(roster, rows.map((r) => ({ ...r, played: r.matchNumber <= 27 })))).toEqual(["Leo", "Henry", "Ethan", "Oliver", "Aaron"]);
  expect(scoutNames(roster, rows.map((r) => ({ ...r, played: true })))).toHaveLength(10);
  expect(scoutRows(roster, rows, "Nobody")).toEqual([]);
});

test("cellName says who the robot is assigned to", () => {
  const row = { matchUuid: "m", matchNumber: 3, matchType: "qualification", label: "Q3", played: true, time: null, cells: [] };
  const c = { teamNumber: 23636, name: "Pymble Bees", alliance: "blue", presenceUuid: "p", teamUuid: "t", reports: 0 };
  expect(cellName(row as never, c, true, ["Henry", "Choon Kai"])).toBe("Q3, blue, 23636 Pymble Bees, no report, assigned to Henry and Choon Kai, scout this robot");
});

test("from Q28 only the five Sunday scouts are on: Leo from Q36, and after that everyone rests and nobody is on more than 8 matches running", () => {
  const sunday = ["Aaron", "Oliver", "Ethan", "Henry", "Leo"];
  const on = (n: number) => q(n).cells.flatMap((c) => assigned(roster, q(n), c.teamNumber));
  for (let n = 28; n <= 63; n++) on(n).forEach((s) => expect(sunday).toContain(s));
  for (let n = 28; n <= 35; n++) expect(on(n)).not.toContain("Leo");
  for (let n = 28; n <= 63; n++) { expect(roster.matches[n].double).toBeUndefined(); expect(on(n)).toHaveLength(4); }
  expect(on(36)).toContain("Leo");
  sunday.forEach((s) => {
    let run = 0, longest = 0, rests = 0;
    for (let n = 36; n <= 63; n++) { const here = roster.matches[n].scouts.map((x) => roster.names[x]).includes(s); run = here ? run + 1 : 0; rests += here ? 0 : 1; longest = Math.max(longest, run); }
    expect(longest).toBeLessThanOrEqual(8);
    expect(rests).toBeGreaterThanOrEqual(4);
  });
});
