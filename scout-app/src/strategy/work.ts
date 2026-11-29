import type { TeamsTab } from "../shared/api";
import type { Earlier } from "./api";
import { orderForecasts, type OprRow } from "./logic";
import { carryOpr, fitOpr, oprHistory, type Played } from "./opr";
import { bonusRates, isPlayed, label, officialShare, scoutForecasts, strengths, type Game } from "./scouted";
import type { Model } from "./StrategyApp";
import type { Projection, Rating } from "./types";

// `earlier` is the earlier events the OPRs start from; empty when that read failed (the OPRs then use this event alone).
// `roster` is the event's team list, read only when the event has no matches (a scrimmage with no schedule), so its
// teams still show; otherwise empty.
export type Read = { ratings: Rating[]; projections: Projection[]; games: Game[]; earlier: Earlier[]; roster: { teamNumber: number; name: string }[] };

// From the read and the scouting: every team's strength, the scouting forecasts, our OPR and its history (played
// matches in time order, starting from the OPRs carried out of earlier events), each team's official shares, and the names.
const timeOrder = (a: Game, b: Game) => (a.time ?? "").localeCompare(b.time ?? "") || Number(a.level === "playoff") - Number(b.level === "playoff") || a.number - b.number;
export function work(read: Read, scouting: TeamsTab | null) {
  const { ratings, projections, games, roster } = read;
  const profiles = new Map((scouting?.teams ?? []).map((t) => [t.teamNumber, t]));
  const prof = (t: number) => profiles.get(t);
  const all = [...new Set([...games.flatMap((g) => [...g.red, ...g.blue]), ...projections.map((p) => p.teamNumber), ...profiles.keys(), ...roster.map((r) => r.teamNumber)])].sort((a, b) => a - b);
  const nameOf = (t: number) => profiles.get(t)?.name || ratings.find((r) => r.teamNumber === t)?.teamName || projections.find((p) => p.teamNumber === t)?.teamName || roster.find((r) => r.teamNumber === t)?.name || "";
  const st = strengths(all, games, prof);
  const rates = bonusRates(games, projections);
  const forecasts = orderForecasts(scoutForecasts(games, st, rates, nameOf));
  const scored = (gs: Game[]): Played[] => gs.filter(isPlayed).sort(timeOrder).map((g) => ({ label: label(g), red: g.red, blue: g.blue, redScore: g.redScore!, blueScore: g.blueScore! }));
  const played = scored(games);
  const starts = carryOpr(read.earlier.map((e) => ({ code: e.code, games: scored(e.games) })));
  const fit = fitOpr(played, starts, all);
  const hive = new Map(ratings.map((r) => [r.teamNumber, r.hiveRating]));
  const r1 = (x: number) => Math.round(x * 10) / 10;
  const teams: OprRow[] = all.map((t) => {
    const f = fit.get(t);
    return { teamNumber: t, teamName: nameOf(t), opr: f ? r1(f.opr) : null, oprSe: f ? r1(f.se) : null, hiveRating: hive.get(t) ?? null };
  });
  const shares = new Map(all.map((t) => [t, games.map((g) => officialShare(g, t, prof)).filter((v): v is number => v != null)]));
  const model: Model = { ratings, projections, games, forecasts, teams, history: oprHistory(played, starts, all), starts };
  return { model, profiles, shares, st, rates, byUuid: new Map(games.map((g) => [g.matchUuid, g])) };
}
