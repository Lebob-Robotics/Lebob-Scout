// Read-only replay on real Foundry data: how much better is a team at its next event than at its last one, by the
// days between them? Answers "what should a figure carried in from an earlier event be multiplied by". Skipped in the
// normal test run. Run from scout-app/ with the token loaded:
//   set -a; . ~/.config/lebob-foundry.env; set +a; GROWTH_CHECK=1 npx vitest run scripts/growth-check.test.ts --disable-console-intercept
// GROWTH_CACHE=<file> keeps the events, matches and presences read from Foundry, so a second run reads nothing.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createClient } from "@osdk/client";
import { $ontologyRid, Event, Match, Presence } from "@lebob-scout/sdk";
import { test } from "vitest";
import { MADE_UP, toGames } from "../src/strategy/api";
import { fitOpr, type Played } from "../src/strategy/opr";
import { isPlayed, label, type Game } from "../src/strategy/scouted";

const url = "https://lebob.euw-3.palantirfoundry.co.uk";
type Ev = { eventUuid: string; eventCode: string; country: string; dateStart: string; eventType: string };
type Raw = { events: Ev[]; matches: Match.Props[]; presences: Presence.Props[] };

async function read(): Promise<Raw> {
  const cache = process.env.GROWTH_CACHE;
  if (cache && existsSync(cache)) return JSON.parse(readFileSync(cache, "utf8"));
  const token = process.env.FOUNDRY_TOKEN;
  if (!token) throw new Error("FOUNDRY_TOKEN is not set");
  const client = createClient(url, $ontologyRid, async () => token);
  const all = async <T>(rows: AsyncIterable<T>) => { const out: T[] = []; for await (const r of rows) out.push(r); return out; };
  const events = (await all(client(Event).asyncIter())).map((e) => ({ eventUuid: e.eventUuid, eventCode: e.eventCode ?? "", country: e.country ?? "", dateStart: e.dateStart ?? "", eventType: e.eventType ?? "" }));
  const matches = (await all(client(Match).asyncIter())).map((m) => ({ ...m })) as Match.Props[];
  const presences = (await all(client(Presence).asyncIter())).map((p) => ({ ...p })) as Presence.Props[];
  const raw = { events, matches, presences };
  if (cache) writeFileSync(cache, JSON.stringify(raw));
  return raw;
}

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : NaN; };
const f2 = (x: number) => (Number.isFinite(x) ? x.toFixed(2) : "–");

test.skipIf(!process.env.GROWTH_CHECK)("growth between a team's events", async () => {
  const { events, matches, presences } = await read();
  const psBy = new Map<string, Presence.Props[]>();
  presences.forEach((p) => { if (p.matchUuid) psBy.set(p.matchUuid, [...(psBy.get(p.matchUuid) ?? []), p]); });
  const msBy = new Map<string, Match.Props[]>();
  matches.forEach((m) => { if (m.eventUuid) msBy.set(m.eventUuid, [...(msBy.get(m.eventUuid) ?? []), m]); });
  console.log(`read ${events.length} events, ${matches.length} matches, ${presences.length} presences`);

  // Each real event with at least 8 scored qualifications: its games and each team's OPR from its own scores alone.
  type Fitted = Ev & { at: number; quals: Game[]; opr: Map<number, number>; mean: number };
  const fitted: Fitted[] = [];
  events.forEach((e) => {
    const at = Date.parse(e.dateStart);
    if (MADE_UP.test(e.eventCode) || !Number.isFinite(at)) return;
    const ms = msBy.get(e.eventUuid) ?? [];
    const quals = toGames(ms, ms.flatMap((m) => psBy.get(m.matchUuid) ?? [])).filter((g) => g.level === "qual" && isPlayed(g));
    if (quals.length < 8) return;
    const played: Played[] = quals.map((g) => ({ label: label(g), red: g.red, blue: g.blue, redScore: g.redScore!, blueScore: g.blueScore! }));
    const opr = new Map([...fitOpr(played)].map(([t, f]) => [t, f.opr]));
    fitted.push({ ...e, at, quals, opr, mean: [...opr.values()].reduce((a, b) => a + b, 0) / opr.size });
  });
  fitted.sort((a, b) => a.at - b.at);
  const types = new Map<string, number>();
  fitted.forEach((e) => types.set(e.eventType, (types.get(e.eventType) ?? 0) + 1));
  console.log(`${fitted.length} events fitted, ${fitted[0]?.dateStart.slice(0, 10)} to ${fitted.at(-1)?.dateStart.slice(0, 10)}; types:`, JSON.stringify(Object.fromEntries(types)));

  // The field by week: the average robot's OPR at events starting that week.
  const week0 = fitted[0].at;
  const weeks = new Map<number, number[]>();
  fitted.forEach((e) => { const w = Math.floor((e.at - week0) / (7 * 86_400_000)); weeks.set(w, [...(weeks.get(w) ?? []), e.mean]); });
  console.log("average robot by week of season:", [...weeks].sort((a, b) => a[0] - b[0]).map(([w, xs]) => `w${w} ${f2(xs.reduce((a, b) => a + b, 0) / xs.length)} (${xs.length})`).join(", "));

  // Every team's consecutive events: its OPR at the earlier one, at the later one, and the days between.
  type Pair = { team: number; days: number; from: number; to: number; top: boolean; country: string; champs: boolean; e2: Fitted };
  const last = new Map<number, Fitted>();
  const pairs: Pair[] = [];
  fitted.forEach((e) => {
    e.opr.forEach((to, team) => {
      const prev = last.get(team);
      if (prev && prev.at < e.at) {
        const rank = [...prev.opr.values()].filter((v) => v > prev.opr.get(team)!).length / prev.opr.size;
        pairs.push({ team, days: Math.round((e.at - prev.at) / 86_400_000), from: prev.opr.get(team)!, to, top: rank < 0.2, country: e.country, champs: /champ/i.test(e.eventType), e2: e });
      }
    });
    e.opr.forEach((_, team) => last.set(team, e));
  });
  const BUCKETS: [string, number, number][] = [["1-10", 1, 10], ["11-17", 11, 17], ["18-24", 18, 24], ["25-35", 25, 35], ["36+", 36, 999]];
  const row = (name: string, ps: Pair[]) => {
    const sum = (k: "from" | "to") => ps.reduce((a, p) => a + p[k], 0);
    const ratios = ps.filter((p) => p.from >= 10).map((p) => p.to / p.from);
    return `  ${name.padEnd(8)} n=${String(ps.length).padStart(5)}  from ${f2(sum("from") / ps.length).padStart(6)}  to ${f2(sum("to") / ps.length).padStart(6)}  ratio of means ${f2(sum("to") / sum("from"))}  median ratio ${f2(median(ratios))}  better at next ${ps.length ? Math.round(100 * ps.filter((p) => p.to > p.from).length / ps.length) : 0}%`;
  };
  const table = (title: string, ps: Pair[]) => {
    console.log(`${title} (${ps.length} team pairs)`);
    BUCKETS.forEach(([n, lo, hi]) => console.log(row(n, ps.filter((p) => p.days >= lo && p.days <= hi))));
    console.log(row("all", ps));
  };
  table("\nEvery team, days between its events", pairs);
  table("\nTop fifth at the earlier event", pairs.filter((p) => p.top));
  table("\nAustralia", pairs.filter((p) => p.country === "Australia" || p.country === "AU"));
  table("\nInto a championship-type event", pairs.filter((p) => p.champs));
  console.log("countries:", JSON.stringify(Object.fromEntries([...new Set(pairs.map((p) => p.country))].map((c) => [c, pairs.filter((p) => p.country === c).length]).sort((a, b) => (b[1] as number) - (a[1] as number)).slice(0, 8))));

  // The replay: forecast each qualification at the later event as the four robots' carried OPRs times g, and find the
  // g with the least squared error (g = Σ score × carried / Σ carried²), for alliances where both robots carried one in.
  const carriedAt = new Map<Fitted, Map<number, { opr: number; days: number }>>();
  pairs.forEach((p) => { const m = carriedAt.get(p.e2) ?? new Map(); m.set(p.team, { opr: p.from, days: p.days }); carriedAt.set(p.e2, m); });
  const best = (name: string, keep: (days: number, e: Fitted) => boolean) => {
    let sp = 0, pp = 0, n = 0, e1 = 0;
    const rowsOf: [number, number][] = [];
    carriedAt.forEach((cs, e) => e.quals.forEach((g) => [[g.red, g.redScore!], [g.blue, g.blueScore!]].forEach(([ts, score]) => {
      const c = (ts as number[]).map((t) => cs.get(t));
      if (c.some((x) => !x)) return;
      const days = c.reduce((a, x) => a + x!.days, 0) / c.length;
      if (!keep(days, e)) return;
      const pred = c.reduce((a, x) => a + x!.opr, 0);
      sp += (score as number) * pred; pp += pred * pred; n++; rowsOf.push([pred, score as number]);
    })));
    const g = sp / pp;
    rowsOf.forEach(([pred, score]) => { e1 += (score - pred) ** 2; });
    const eg = rowsOf.reduce((a, [pred, score]) => a + (score - g * pred) ** 2, 0);
    console.log(`  ${name.padEnd(22)} alliances=${String(n).padStart(5)}  best multiplier ${f2(g)}  error ×1: ${f2(Math.sqrt(e1 / n))}  with multiplier: ${f2(Math.sqrt(eg / n))}`);
  };
  console.log("\nReplay: the multiplier on carried OPRs that forecasts the later event's alliance scores best");
  BUCKETS.forEach(([nme, lo, hi]) => best(`${nme} days`, (d) => d >= lo && d <= hi));
  best("all", () => true);
  best("Australia", (_, e) => e.country === "Australia" || e.country === "AU");
  best("Australia 11-24 days", (d, e) => (e.country === "Australia" || e.country === "AU") && d >= 11 && d <= 24);
  best("championship-type", (_, e) => /champ/i.test(e.eventType));
  const topAt = new Map<Fitted, Set<number>>();
  pairs.forEach((p) => { if (p.top) topAt.set(p.e2, (topAt.get(p.e2) ?? new Set()).add(p.team)); });
  const bestTop = (name: string, lo: number, hi: number) => {
    let sp = 0, pp = 0, n = 0;
    carriedAt.forEach((cs, e) => e.quals.forEach((g) => [[g.red, g.redScore!], [g.blue, g.blueScore!]].forEach(([ts, score]) => {
      const tsn = ts as number[];
      if (!tsn.every((t) => cs.has(t) && topAt.get(e)?.has(t))) return;
      const days = tsn.reduce((a, t) => a + cs.get(t)!.days, 0) / tsn.length;
      if (days < lo || days > hi) return;
      const pred = tsn.reduce((a, t) => a + cs.get(t)!.opr, 0);
      sp += (score as number) * pred; pp += pred * pred; n++;
    })));
    console.log(`  ${name.padEnd(22)} alliances=${String(n).padStart(5)}  best multiplier ${f2(sp / pp)}`);
  };
  bestTop("both robots top fifth", 1, 999);
  bestTop("top fifth, 11-24 days", 11, 24);

  // The app's own OPR, replayed: each qualification forecast from the matches before it, starting from the carried
  // OPRs times g. Alliance score error over all qualifications where every robot had an OPR, and over each team's
  // first match alone.
  console.log("\nThe app's OPR replayed with the carried OPRs multiplied by g (alliance score error)");
  for (const g of [1, 1.1, 1.15, 1.2, 1.25]) {
    let se = 0, n = 0, se1 = 0, n1 = 0;
    carriedAt.forEach((cs, e) => {
      const start = new Map([...cs].map(([t, c]) => [t, { opr: c.opr * g, event: "" }]));
      const played: Played[] = e.quals.map((q) => ({ label: label(q), red: q.red, blue: q.blue, redScore: q.redScore!, blueScore: q.blueScore! }));
      const teams = [...e.opr.keys()];
      const seen = new Set<number>();
      played.forEach((m, k) => {
        const fit = fitOpr(played.slice(0, k), start, teams);
        ([[m.red, m.redScore], [m.blue, m.blueScore]] as [number[], number][]).forEach(([ts, score]) => {
          if (!ts.every((t) => fit.has(t))) return;
          const err = (score - ts.reduce((a, t) => a + fit.get(t)!.opr, 0)) ** 2;
          se += err; n++;
          if (ts.every((t) => !seen.has(t) && cs.has(t))) { se1 += err; n1++; }
        });
        [...m.red, ...m.blue].forEach((t) => seen.add(t));
      });
    });
    console.log(`  g=${g.toFixed(2)}  all matches: ${f2(Math.sqrt(se / n))} (${n} alliances)   both robots' first match, carried in: ${f2(Math.sqrt(se1 / n1))} (${n1})`);
  }
}, 600_000);
