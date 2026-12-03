// A dry run of the Australia Championship through the strategy app's own code, to find problems before the day.
// It takes the real team list, the real earlier events (for the starting OPRs) and the real carried scouting from
// Foundry, makes up a schedule (6 qualifications a team) and plays it one match at a time with made-up scores and
// made-up scouting (7 robot-matches in 10 scouted). After every match it runs everything the screens run and checks
// the figures are sane, then plays the alliance selection and playoffs. Skipped in the normal test run. Run from
// scout-app/ with the token loaded:
//   set -a; . ~/.config/lebob-foundry.env; set +a; SIM_CHECK=1 npx vitest run scripts/sim-event.test.ts --disable-console-intercept
// SIM_CACHE=<file> keeps what was read from Foundry, so a second run reads nothing. SIM_SEED=<n> changes the dice.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createClient } from "@osdk/client";
import { $ontologyRid } from "@lebob-scout/sdk";
import { expect, test } from "vitest";
import { createApi, type TeamsTab } from "../src/shared/api";
import { createStrategyApi, type Earlier } from "../src/strategy/api";
import { readCarried, type Carried } from "../src/strategy/carry";
import { customGame } from "../src/strategy/custom";
import { defaultMatch, favouriteWon, likely, matchLabels, nextOurs, pointsFigure, ratingRows, robotsOf, scaleMax, scoutedMatchPoints } from "../src/strategy/logic";
import { ourView, playOut } from "../src/strategy/playout";
import { officialShare, scoutForecasts, type Game } from "../src/strategy/scouted";
import type { Forecast, Projection } from "../src/strategy/types";
import { work } from "../src/strategy/work";

const url = "https://lebob.euw-3.palantirfoundry.co.uk";
const OURS = 29550;
type Real = { roster: { teamNumber: number; name: string }[]; earlier: Earlier[]; carried: [number, Carried][] };

async function real(): Promise<Real> {
  const cache = process.env.SIM_CACHE;
  if (cache && existsSync(cache)) return JSON.parse(readFileSync(cache, "utf8"));
  const token = process.env.FOUNDRY_TOKEN;
  if (!token) throw new Error("FOUNDRY_TOKEN is not set");
  const client = createClient(url, $ontologyRid, async () => token);
  const api = createStrategyApi(client, createApi(client));
  const events = await api.ourEvents();
  const event = events.find((e) => e.eventCode === "AUCMP");
  if (!event) throw new Error("AUCMP is not one of our events");
  const [roster, earlier, carried] = await Promise.all([api.roster(event.eventUuid), api.earlier(event.eventUuid), readCarried((e) => api.teamsTab(e), event, events)]);
  const out = { roster: roster.map((r) => ({ teamNumber: r.teamNumber, name: r.name })), earlier, carried: [...carried] };
  if (cache) writeFileSync(cache, JSON.stringify(out));
  return out;
}

// The same dice every run (mulberry32), and a bell-shaped draw from them.
function dice(seed: number) {
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const bell = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  return { next, bell };
}

test.skipIf(!process.env.SIM_CHECK)("a dry run of the championship", async () => {
  const { roster, earlier, carried: carriedRows } = await real();
  const carried = new Map(carriedRows);
  const { next, bell } = dice(Number(process.env.SIM_SEED ?? 7));
  const teams = roster.map((r) => r.teamNumber);
  const problems: string[] = [];
  const bad = (what: string) => { if (problems.length < 60 && !problems.includes(what)) problems.push(what); };
  const finite = (x: unknown) => typeof x === "number" && Number.isFinite(x);

  // What each robot really adds: its starting figure (the app's own, before any match) moved up or down at random.
  const before = work({ ratings: [], projections: [], games: [], earlier, roster }, null, carried);
  const start = new Map(before.model.teams.map((t) => [t.teamNumber, t.opr]));
  const typical = [...start.values()].filter((v): v is number => v != null).reduce((a, b, _, xs) => a + b / xs.length, 0);
  const truth = new Map(teams.map((t) => [t, Math.max(5, (start.get(t) ?? typical) * Math.exp(0.25 * bell()))]));
  console.log(`teams ${teams.length}; with a starting OPR ${[...start.values()].filter((v) => v != null).length}; with carried scouting ${teams.filter((t) => carried.has(t)).length}; typical robot ${typical.toFixed(1)}`);
  console.log("no starting figure at all:", teams.filter((t) => !before.st.has(t)).join(", ") || "none");

  // The schedule: rounds in which every team plays once, 6 rounds, 4 robots a match.
  const ROUNDS = 6;
  const quals: Game[] = [];
  let leftover: number[] = [];
  for (let r = 0; r < ROUNDS; r++) {
    const order = [...leftover, ...[...teams].map((t) => [next(), t] as const).sort((a, b) => a[0] - b[0]).map(([, t]) => t).filter((t) => !leftover.includes(t))];
    const full = order.length - (order.length % 4);
    for (let i = 0; i < full; i += 4) {
      const n = quals.length + 1, minutes = (n - 1) * 7, day = n <= 40 ? "05" : "06", at = n <= 40 ? minutes : (n - 41) * 7;
      // Times as Foundry stores them: the event's wall clock with a Z on the end.
      quals.push({ matchUuid: `sim-q${n}`, level: "qual", number: n, time: `2026-12-${day}T${String(9 + Math.floor(at / 60)).padStart(2, "0")}:${String(at % 60).padStart(2, "0")}:00Z`, red: [order[i], order[i + 1]], blue: [order[i + 2], order[i + 3]], redScore: null, blueScore: null });
    }
    leftover = order.slice(full);
  }
  const perTeam = teams.map((t) => quals.filter((g) => [...g.red, ...g.blue].includes(t)).length);
  console.log(`schedule: ${quals.length} qualifications, ${Math.min(...perTeam)} to ${Math.max(...perTeam)} a team`);

  // One match played: each robot's own points, the alliance scores, and what our scouts saw (7 in 10, a little off).
  const own = new Map<string, number>();
  const scouted = new Map<number, { matchType: string; matchNumber: number; points: number; label: string }[]>();
  const play = (g: Game, special?: "tie" | "zero") => {
    const pts = (t: number) => (special === "zero" ? 0 : Math.max(0, truth.get(t)! * (1 + 0.3 * bell())));
    const side = (ts: number[]) => ts.map((t) => { const p = pts(t); own.set(`${g.matchUuid}|${t}`, p); return p; }).reduce((a, b) => a + b, 0);
    g.redScore = Math.round(side(g.red));
    g.blueScore = Math.round(side(g.blue));
    if (special === "tie") g.blueScore = g.redScore;
    [...g.red, ...g.blue].forEach((t) => {
      if (next() > 0.7) return;
      const type = g.level === "qual" ? "qualification" : "playoff";
      scouted.set(t, [...(scouted.get(t) ?? []), { matchType: type, matchNumber: g.number, points: Math.max(0, own.get(`${g.matchUuid}|${t}`)! + 5 * bell()), label: `${g.level === "qual" ? "Q" : "P"}${g.number}` }]);
    });
  };
  const teamsTab = (): TeamsTab => ({
    teams: teams.map((t) => {
      const ms = scouted.get(t) ?? [], xs = ms.map((m) => m.points);
      return { teamNumber: t, name: roster.find((r) => r.teamNumber === t)!.name, matches: xs.length, points: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0, pointsLow: xs.length ? Math.min(...xs) : undefined, pointsHigh: xs.length ? Math.max(...xs) : undefined, matchPoints: ms, breakages: [], reports: [] };
    }),
  } as unknown as TeamsTab);
  // The standing as the old model's RankProjection gives it: 3 RP a win, 1 a tie, 1 bonus for 150 points.
  const standing = (games: Game[]): Projection[] => {
    const rows = teams.map((t) => {
      let rp = 0, played = 0;
      games.filter((g) => g.level === "qual" && g.redScore != null).forEach((g) => {
        const s = g.red.includes(t) ? "red" : g.blue.includes(t) ? "blue" : null;
        if (!s) return;
        played++;
        const [mine, theirs] = s === "red" ? [g.redScore!, g.blueScore!] : [g.blueScore!, g.redScore!];
        rp += (mine > theirs ? 3 : mine === theirs ? 1 : 0) + (mine >= 150 ? 1 : 0);
      });
      return { t, rp, rs: played ? rp / played : 0 };
    }).sort((a, b) => b.rs - a.rs || a.t - b.t);
    return rows.map((r, i) => ({ teamNumber: r.t, teamName: "", rankNow: i + 1, rpNow: r.rp, rsNow: r.rs, expRank: null, medianRank: null, expRs: null, pRank1: null, pTop4: null, pTop8: null, remaining: null, rsNeededRank1: null, rsNeededRank4: null, rsNeededRank8: null }));
  };

  // Everything the screens work out, checked after every match.
  let slowest = 0;
  const run = (games: Game[], tag: string, withCarry = true) => {
    const t0 = performance.now();
    const projections = standing(games);
    const tab = teamsTab();
    const w = work({ ratings: [], projections, games, earlier, roster: games.length ? [] : roster }, tab, withCarry ? carried : new Map());
    const ms = performance.now() - t0;
    if (withCarry) slowest = Math.max(slowest, ms);
    const { model, st, rates, profiles, shares } = w;
    model.forecasts.forEach((f) => {
      const name = `${tag} ${f.level} ${f.number}`;
      if (f.missing?.length) bad(`${name}: no forecast, nothing known about ${f.missing.join(", ")}`);
      if (f.redScore == null) return;
      for (const [k, v] of Object.entries({ redScore: f.redScore, blueScore: f.blueScore, redLow80: f.redLow80, redHigh80: f.redHigh80, blueLow80: f.blueLow80, blueHigh80: f.blueHigh80, pRed: f.pRed, pBlue: f.pBlue, pTie: f.pTie })) if (!finite(v)) bad(`${name}: ${k} is ${v}`);
      if (Math.abs(f.pRed! + f.pBlue! + f.pTie! - 1) > 0.02) bad(`${name}: chances add to ${(f.pRed! + f.pBlue! + f.pTie!).toFixed(2)}`);
      if (f.redLow80! > f.redScore! || f.redHigh80! < f.redScore!) bad(`${name}: red range does not hold its score`);
      if (f.redScore! < 0 || f.blueScore! < 0) bad(`${name}: an expected score below 0 (${f.redScore} to ${f.blueScore})`);
      if (f.redLow80! < -20 || f.blueLow80! < -20) bad(`${name}: a range reaching far below 0 (${f.redLow80} / ${f.blueLow80})`);
      if (f.level === "qual" && !f.played && (!finite(f.redRp) || !finite(f.blueRp))) bad(`${name}: expected RP is ${f.redRp} / ${f.blueRp}`);
      robotsOf(f, (t) => scoutedMatchPoints(profiles.get(t)?.matchPoints, f), (t) => { const g = w.byUuid.get(f.matchUuid); return g ? officialShare(g, t, (n) => profiles.get(n)) : null; });
      favouriteWon(f);
    });
    model.teams.forEach((t) => {
      if (t.opr != null && (!finite(t.opr) || !finite(t.oprSe))) bad(`${tag}: OPR of ${t.teamNumber} is ${t.opr} ± ${t.oprSe}`);
      if (t.opr != null && t.opr < -25) bad(`${tag}: OPR of ${t.teamNumber} is far below 0 (${t.opr})`);
      const s = st.get(t.teamNumber);
      if (!s) bad(`${tag}: ${t.teamNumber} has no strength`);
      else if (!finite(s.mean) || !finite(s.sd) || s.sd <= 0) bad(`${tag}: strength of ${t.teamNumber} is ${s.mean} ± ${s.sd}`);
    });
    model.history.forEach((h) => { if (!finite(h.opr)) bad(`${tag}: OPR history of ${h.teamNumber} has ${h.opr}`); });
    const points = (n: number) => pointsFigure(profiles.get(n), shares.get(n) ?? [], withCarry ? carried.get(n) : undefined);
    const rows = ratingRows(model.teams, projections, (n) => profiles.get(n), points);
    if (rows.length !== teams.length) bad(`${tag}: the Event table has ${rows.length} rows for ${teams.length} teams`);
    scaleMax(model.teams.map((r) => (r.opr == null ? 0 : likely(r.opr, r.oprSe)?.high ?? r.opr)));
    matchLabels(model.forecasts); nextOurs(model.forecasts, OURS); defaultMatch(model.forecasts, OURS);
    const labels = [...matchLabels(model.forecasts).values()];
    if (new Set(labels).size !== labels.length) bad(`${tag}: two matches share a label`);
    for (const n of [4, 6, 8]) {
      const p = playOut(games, projections, st, rates, n);
      if (p.alliances.length !== n) bad(`${tag}: ${p.alliances.length} alliances picked for ${n}`);
      const picked = p.alliances.flatMap((a) => [a.captain, a.pick]);
      if (new Set(picked).size !== picked.length) bad(`${tag}: a team is in two alliances`);
      if (p.rows.some((r) => !finite(r.predRs) || !finite(r.predRp))) bad(`${tag}: the play-out has a figure that is not a number`);
      ourView(p, OURS);
    }
    const four: [number, number, number, number] = [teams[0], teams[1], teams[2], teams[3]];
    const [c] = scoutForecasts([customGame(four)], st, rates, () => "");
    if (c.redScore == null) bad(`${tag}: a custom match has no forecast`);
    return { w, projections, ms };
  };

  // The event, one match at a time. Before each match its forecast is kept, with and without the carried scouting,
  // to see afterwards how good the forecasts were.
  type Kept = { f: Forecast; g: Game; stage: number };
  const kept: Kept[] = [], keptPlain: Kept[] = [];
  const sources = new Map<string, number>();
  for (let k = 0; k < quals.length; k++) {
    const { w } = run(quals, `before Q${k + 1}`);
    const g = quals[k];
    const stage = Math.min(...[...g.red, ...g.blue].map((t) => quals.slice(0, k).filter((x) => [...x.red, ...x.blue].includes(t)).length));
    kept.push({ f: w.model.forecasts.find((f) => f.matchUuid === g.matchUuid)!, g, stage });
    keptPlain.push({ f: run(quals, `no carry, before Q${k + 1}`, false).w.model.forecasts.find((f) => f.matchUuid === g.matchUuid)!, g, stage });
    if (k === 0 || k === 21 || k === 42) { const c = new Map<string, number>(); w.st.forEach((s) => c.set(s.source, (c.get(s.source) ?? 0) + 1)); console.log(`before Q${k + 1}: strengths from`, JSON.stringify(Object.fromEntries(c))); }
    play(g, k === 9 ? "tie" : k === 17 ? "zero" : undefined);
    if (k === 0) [...w.st.values()].forEach((s) => sources.set(s.source, (sources.get(s.source) ?? 0) + 1));
  }
  const end = run(quals, "after the qualifications");
  console.log(`slowest refresh of the figures: ${slowest.toFixed(0)} ms; at the end: ${end.ms.toFixed(0)} ms`);

  const score = (name: string, ks: Kept[]) => {
    const ok = ks.filter((k) => k.f?.redScore != null);
    const sides = ok.flatMap((k) => [[k.f.redScore!, k.f.redLow80!, k.f.redHigh80!, k.g.redScore!], [k.f.blueScore!, k.f.blueLow80!, k.f.blueHigh80!, k.g.blueScore!]]);
    const rmse = Math.sqrt(sides.reduce((a, [p, , , s]) => a + (s - p) ** 2, 0) / sides.length);
    const held = sides.filter(([, lo, hi, s]) => s >= lo && s <= hi).length / sides.length;
    const decided = ok.filter((k) => k.g.redScore !== k.g.blueScore && k.f.redScore !== k.f.blueScore);
    const hits = decided.filter((k) => (k.f.redScore! > k.f.blueScore!) === (k.g.redScore! > k.g.blueScore!)).length / decided.length;
    console.log(`  ${name.padEnd(34)} matches ${String(ok.length).padStart(2)} of ${String(ks.length).padStart(2)}  winner right ${Math.round(hits * 100)}%  score error ${rmse.toFixed(1)}  80% range held ${Math.round(held * 100)}%`);
  };
  console.log("\nForecasts made before each match (made-up scores, so a guide to the shape, not the real accuracy)");
  score("all, as built", kept); score("all, with nothing carried in", keptPlain);
  score("first two rounds, as built", kept.filter((k) => k.stage < 2)); score("first two rounds, nothing carried", keptPlain.filter((k) => k.stage < 2));
  score("last two rounds, as built", kept.filter((k) => k.stage >= 4)); score("last two rounds, nothing carried", keptPlain.filter((k) => k.stage >= 4));

  // Alliance selection and the playoffs: the app's predicted alliances play semi-finals and a final.
  const sel = playOut(quals, end.projections, end.w.st, end.w.rates, 4);
  console.log("\npredicted alliances after the qualifications:", sel.alliances.map((a) => `${a.seed}: ${a.captain}+${a.pick} (${a.strength})`).join("  "));
  const pair = (seed: number): [number, number] => { const a = sel.alliances.find((x) => x.seed === seed)!; return [a.captain, a.pick!]; };
  const playoffs: Game[] = [[1, 4], [2, 3]].map(([a, b], i) => ({ matchUuid: `sim-p${i + 1}`, level: "playoff", number: i + 1, time: `2026-12-06T14:${String(i * 10).padStart(2, "0")}:00Z`, red: pair(a), blue: pair(b), redScore: null, blueScore: null }));
  run([...quals, ...playoffs], "before the playoffs");
  playoffs.forEach((g) => play(g));
  const finalists = playoffs.map((g) => (g.redScore! >= g.blueScore! ? g.red : g.blue));
  const final: Game = { matchUuid: "sim-p3", level: "playoff", number: 3, time: "2026-12-06T15:00:00Z", red: finalists[0], blue: finalists[1], redScore: null, blueScore: null };
  run([...quals, ...playoffs, final], "before the final");
  play(final);
  run([...quals, ...playoffs, final], "after the final");
  // Odd cases the real feed can produce: a match with no time yet, and playoffs that all carry the number 1.
  run([...quals, ...playoffs.map((g) => ({ ...g, time: null })), { ...final, time: null }], "playoffs with no times");

  console.log(`\n${problems.length ? `PROBLEMS (${problems.length}):\n  ${problems.join("\n  ")}` : "No problems found."}`);
  expect(teams.length).toBeGreaterThan(0);
}, 600_000);
