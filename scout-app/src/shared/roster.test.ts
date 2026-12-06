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
  expect(scoutNames(roster, rows)).toEqual(["Leo", "Eason", "Henry", "Ethan", "Aahaan", "Subesh", "Chris", "Oliver", "Aaron"]);
  expect(scoutNames(roster, rows.map((r) => ({ ...r, played: r.matchNumber <= 27 })))).toEqual(["Leo", "Henry", "Ethan", "Aahaan", "Subesh", "Chris", "Oliver", "Aaron"]);
  expect(scoutNames(roster, rows.map((r) => ({ ...r, played: true })))).toHaveLength(10);
  expect(scoutRows(roster, rows, "Nobody")).toEqual([]);
});

test("cellName says who the robot is assigned to", () => {
  const row = { matchUuid: "m", matchNumber: 3, matchType: "qualification", label: "Q3", played: true, time: null, cells: [] };
  const c = { teamNumber: 23636, name: "Pymble Bees", alliance: "blue", presenceUuid: "p", teamUuid: "t", reports: 0 };
  expect(cellName(row as never, c, true, ["Henry", "Choon Kai"])).toBe("Q3, blue, 23636 Pymble Bees, no report, assigned to Henry and Choon Kai, scout this robot");
});

test("Q28 to Q51 are the five Sunday-morning scouts, Q52 on adds Subesh, Chris and Aahaan so those five rest, and nobody is on more than 8 matches running", () => {
  const morning = ["Aaron", "Oliver", "Ethan", "Henry", "Leo"], fresh = ["Subesh", "Chris", "Aahaan"];
  const on = (n: number) => q(n).cells.flatMap((c) => assigned(roster, q(n), c.teamNumber));
  for (let n = 28; n <= 51; n++) on(n).forEach((s) => expect(morning).toContain(s));
  for (let n = 52; n <= 63; n++) on(n).forEach((s) => expect([...morning, ...fresh]).toContain(s));
  for (let n = 28; n <= 35; n++) expect(on(n)).not.toContain("Leo");
  for (let n = 28; n <= 63; n++) { expect(roster.matches[n].double).toBeUndefined(); expect(on(n)).toHaveLength(4); }
  expect(on(36)).toContain("Leo");
  const rests = (s: string) => { let r = 0; for (let n = 52; n <= 63; n++) r += on(n).includes(s) ? 0 : 1; return r; };
  morning.forEach((s) => expect(rests(s)).toBeGreaterThanOrEqual(7));
  ["Oliver", "Aaron"].forEach((s) => expect(rests(s)).toBe(10));
  fresh.forEach((s) => expect(rests(s)).toBe(1));
  for (let n = 52; n <= 58; n++) { expect(on(n)).not.toContain("Henry"); expect(on(n)).not.toContain("Leo"); }
  [...morning, ...fresh].forEach((s) => {
    let run = 0, longest = 0;
    for (let n = 36; n <= 63; n++) { run = on(n).includes(s) ? run + 1 : 0; longest = Math.max(longest, run); }
    expect(longest).toBeLessThanOrEqual(8);
  });
});
