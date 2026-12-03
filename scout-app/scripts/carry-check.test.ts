// Read-only check on real Foundry data that an event's forecasts start with data: every team gets a strength (from
// scouting here, scouting carried in from our earlier events, or our OPR) and every match gets a forecast. Skipped in
// the normal test run. Run from scout-app/ with the token loaded:
//   set -a; . ~/.config/lebob-foundry.env; set +a; CARRY_CHECK=1 npx vitest run scripts/carry-check.test.ts
// The event defaults to AUCMP; CARRY_EVENT=<event code> picks another.
import { createClient } from "@osdk/client";
import { $ontologyRid } from "@lebob-scout/sdk";
import { expect, test } from "vitest";
import { createApi } from "../src/shared/api";
import { createStrategyApi } from "../src/strategy/api";
import { carrySources, readCarried } from "../src/strategy/carry";
import { work } from "../src/strategy/work";

const url = "https://lebob.euw-3.palantirfoundry.co.uk";

test.skipIf(!process.env.CARRY_CHECK)("every team has a strength and every match a forecast", async () => {
  const token = process.env.FOUNDRY_TOKEN;
  if (!token) throw new Error("FOUNDRY_TOKEN is not set");
  const client = createClient(url, $ontologyRid, async () => token);
  const api = createStrategyApi(client, createApi(client));
  const code = (process.env.CARRY_EVENT ?? "AUCMP").toUpperCase();
  const events = await api.ourEvents();
  console.log("our events:", events.map((e) => `${e.eventCode} "${e.eventName}" ${e.dateStart}`).join(" | "));
  const event = events.find((e) => e.eventCode.toUpperCase() === code);
  if (!event) throw new Error(`${code} is not one of our events`);
  console.log("carries from:", carrySources(event, events).map((e) => e.eventCode).join(", ") || "nothing");

  const id = event.eventUuid;
  const [ratings, projections, games, earlier, scouting, carried] = await Promise.all([
    api.ratings(id), api.projections(id), api.games(id), api.earlier(id), api.teamsTab(id), readCarried((e) => api.teamsTab(e), event, events),
  ]);
  const roster = games.length ? [] : await api.roster(id);
  const { model, st } = work({ ratings, projections, games, earlier, roster }, scouting, carried);

  const teams = model.teams.map((t) => t.teamNumber);
  const by = (source: string) => teams.filter((t) => st.get(t)?.source === source);
  const from = new Map<string, number>();
  carried.forEach((c, t) => { if (teams.includes(t)) from.set(c.name, (from.get(c.name) ?? 0) + 1); });
  const none = teams.filter((t) => !st.has(t));
  const noForecast = model.forecasts.filter((f) => f.redScore == null);
  console.log(JSON.stringify({
    event: code, teams: teams.length, matches: games.length, earlierEvents: earlier.length,
    scoutedHere: by("scouted").length, carried: by("carried").length, byOpr: by("opr").length, byOfficialShare: by("official").length,
    carriedFrom: Object.fromEntries(from), noStrength: none, matchesWithNoForecast: noForecast.map((f) => `${f.level} ${f.number}`),
  }, null, 1));
  const top = [...model.teams].sort((a, b) => (b.opr ?? -1e9) - (a.opr ?? -1e9)).slice(0, 15);
  console.log("top 15 by OPR:\n" + top.map((t) => {
    const s = st.get(t.teamNumber);
    return `  ${t.teamNumber} ${t.teamName}: OPR ${t.opr ?? "none"}, strength ${s ? `${s.mean.toFixed(1)} ±${s.sd.toFixed(1)} (${s.source}${s.from ? `, from ${s.from}` : ""})` : "none"}`;
  }).join("\n"));
  expect(teams.length).toBeGreaterThan(0);
  expect(none).toEqual([]);
  expect(noForecast).toEqual([]);
}, 120_000);
