import { expect, test } from "vitest";
import { carryScouting, carrySources, readCarried, shortName } from "./carry";

const ev = (eventCode: string, dateStart: string, eventName = eventCode) => ({ eventUuid: eventCode.toLowerCase(), eventCode, eventName, dateStart });
// As in Foundry: the scrimmage is one of our own events (an LB code) but its matches were real.
const qual = ev("AUPEQ", "2026-11-15", "Western Australia Qualifier"), scrim = ev("LBSCRIM", "2026-11-29", "WA Scrimmage");
const top = ev("LBTOP10", "2026-11-30", "Top 10 robots, own best match (AU)"), champs = ev("AUCMP", "2026-12-05", "Australia Championship");
const team = (teamNumber: number, points: number, matches = 2, pointsLow?: number, pointsHigh?: number) => ({ teamNumber, matches, points, pointsLow, pointsHigh });

test("an event is called by its name when that is short, else by its code", () => {
  expect([scrim, qual, top].map(shortName)).toEqual(["WA Scrimmage", "AUPEQ", "LBTOP10"]);
  expect(shortName({ eventCode: "AUX", eventName: "" })).toBe("AUX");
});

test("carrySources: our events that began before this one this season, and none for a replay", () => {
  const lastYear = ev("AUOLD", "2025-12-06"), later = ev("AUNEXT", "2027-01-10");
  const all = [champs, top, qual, scrim, lastYear, later];
  expect(carrySources(champs, all).map((e) => e.eventCode)).toEqual(["LBTOP10", "AUPEQ", "LBSCRIM"]);
  expect(carrySources(scrim, all).map((e) => e.eventCode)).toEqual(["AUPEQ"]);
  expect(carrySources(top, all)).toEqual([]);
  // A practice event is read into its own event by the functions, so it is never carried from.
  expect(carrySources(champs, [...all, ev("LBCMPPRAC", "2026-12-04")]).map((e) => e.eventCode)).toEqual(["LBTOP10", "AUPEQ", "LBSCRIM"]);
  expect(carrySources(undefined, all)).toEqual([]);
  expect(carrySources({ ...champs, dateStart: "" }, all)).toEqual([]);
});

test("carryScouting: a replay of the team's best match wins, else the most recent real event", () => {
  const got = carryScouting([
    { event: top, teams: [team(1, 150, 1), team(5, 0, 0)] },
    { event: qual, teams: [team(1, 40), team(2, 35), team(3, 30, 2, 20, 40), team(5, 45)] },
    { event: scrim, teams: [team(1, 60, 3, 50, 70), team(2, 55, 3, 50, 70), team(4, 0, 0)] },
  ]);
  // 1: scouted at all three. Its best match in LBTOP10 wins.
  expect(got.get(1)).toEqual({ points: 150, low: 150, high: 150, matches: 1, code: "LBTOP10", name: "LBTOP10", replay: true });
  // 2: both real events. The scrimmage is the later one.
  expect(got.get(2)).toEqual({ points: 55, low: 50, high: 70, matches: 3, code: "LBSCRIM", name: "WA Scrimmage", replay: false });
  // 3: only the qualifier. 4: listed at the scrimmage but never scouted. 5: in LBTOP10 but not scouted there yet.
  expect(got.get(3)).toMatchObject({ points: 30, low: 20, high: 40, code: "AUPEQ", name: "AUPEQ" });
  expect(got.has(4)).toBe(false);
  expect(got.get(5)).toMatchObject({ points: 45, code: "AUPEQ", replay: false });
  // The order the events are given in changes nothing.
  expect(carryScouting([{ event: top, teams: [team(1, 150)] }, { event: scrim, teams: [team(1, 60)] }, { event: qual, teams: [team(1, 40)] }]).get(1)!.code).toBe("LBTOP10");
  expect(carryScouting([{ event: scrim, teams: [team(2, 55)] }, { event: qual, teams: [team(2, 35)] }]).get(2)!.code).toBe("LBSCRIM");
});

test("carryScouting: a team in NOT_CARRIED is never carried, from any event", () => {
  const sources = [{ event: qual, teams: [team(29550, 54, 5), team(2, 35)] }, { event: scrim, teams: [team(29550, 25, 2), team(2, 55)] }, { event: top, teams: [team(29550, 90, 1), team(11146, 80, 1)] }];
  expect(carryScouting(sources).has(29550)).toBe(false);
  expect(carryScouting(sources).has(11146)).toBe(false);
  expect(carryScouting(sources).get(2)!.code).toBe("LBSCRIM");
});

test("carryScouting: practice runs count match for match, on top of whatever was carried", () => {
  const prac = ev("LBCMPPRAC", "2026-12-04", "AUCMP Practice");
  const got = carryScouting([
    { event: prac, teams: [team(1, 90, 1), team(2, 70, 2, 60, 80), team(3, 40, 1), team(29550, 66, 1), team(4, 0, 0)] },
    { event: top, teams: [team(1, 150, 1)] },
    { event: scrim, teams: [team(2, 50, 3, 40, 60), team(29550, 25, 2)] },
  ]);
  // 1: a replay figure (not grown, worth 1.5 matches) and one practice run: (150 × 1.5 + 90) / 2.5.
  expect(got.get(1)).toMatchObject({ points: 126, weight: 2.5, replay: true, code: "LBCMPPRAC", name: "AUCMP Practice", low: 90, high: 150 });
  // 2: a real event's figure is grown by 1.15 first: (50 × 1.15 × 1.5 + 70 × 2) / 3.5.
  expect(got.get(2)!.points).toBeCloseTo((57.5 * 1.5 + 140) / 3.5);
  expect(got.get(2)).toMatchObject({ weight: 3.5, replay: true });
  // 3: only practice. Its run is its figure, worth one match.
  expect(got.get(3)).toMatchObject({ points: 40, weight: 1, replay: true });
  // Our own robot: its scrimmage is never carried, its practice run is.
  expect(got.get(29550)).toMatchObject({ points: 66, weight: 1 });
  expect(got.has(4)).toBe(false);
});

test("readCarried: reads each source's scouting, and leaves out an event whose read fails", async () => {
  const asked: string[] = [];
  const teamsTab = async (e: string) => {
    asked.push(e);
    if (e === "lbscrim") throw new Error("down");
    return { teams: [team(1, e === "aupeq" ? 40 : 150)] } as never;
  };
  const got = await readCarried(teamsTab, champs, [champs, top, qual, scrim]);
  expect(asked.sort()).toEqual(["aupeq", "lbscrim", "lbtop10"]);
  expect(got.get(1)).toMatchObject({ points: 150, code: "LBTOP10" });
  expect((await readCarried(teamsTab, top, [champs, top, qual, scrim])).size).toBe(0);
});
