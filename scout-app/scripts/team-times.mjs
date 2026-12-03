// Read-only: the timing figures the apps show for one team at one event (Teams tab and cycles), beside its reports'
// raw taps. Run from scout-app/ with the token loaded:
//   set -a; . ~/.config/lebob-foundry.env; set +a; node scripts/team-times.mjs <event code> <team>
import { createClient } from "@osdk/client";
import { $ontologyRid, Event, MatchObservation, teamCycles, teamsTab } from "@lebob-scout/sdk";

const token = process.env.FOUNDRY_TOKEN;
if (!token) throw new Error("FOUNDRY_TOKEN is not set");
const client = createClient("https://lebob.euw-3.palantirfoundry.co.uk", $ontologyRid, async () => token);
const [code, team] = [String(process.argv[2]).toUpperCase(), Number(process.argv[3])];
let event;
for await (const e of client(Event).where({ eventCode: { $eq: code } }).asyncIter()) event = e;
if (!event) throw new Error(`No event ${code}`);
const tab = await client(teamsTab).executeFunction({ eventUuid: event.eventUuid });
const t = tab.teams.find((x) => x.teamNumber === team);
console.log("timeZone:", tab.timeZone, "| coverage:", JSON.stringify({ ...tab.coverage, rows: tab.coverage.rows.length }));
if (t) {
  const { reports, squares: _sq, starts: _st, autoPaths: _ap, matchPoints, ...figures } = t;
  console.log("teams tab:", JSON.stringify(figures));
  console.log("matchPoints:", JSON.stringify(matchPoints), "| reports:", JSON.stringify(reports));
}
const cyc = (await client(teamCycles).executeFunction({ eventUuid: event.eventUuid })).find((c) => c.teamNumber === team);
if (cyc) {
  const { squares: _sq, routes: _ro, cycles, average: _av, ...figures } = cyc;
  console.log("cycles:", JSON.stringify(figures));
  console.log("each cycle:", cycles.map((c) => `${c.label} ${c.seconds == null ? "–" : c.seconds.toFixed(1)}s (collect ${c.collectSeconds?.toFixed(1) ?? "–"}, travel ${c.travelSeconds?.toFixed(1) ?? "–"}, shoot ${c.shootSeconds?.toFixed(1) ?? "–"}) x${c.pieces}`).join(" | "));
}
for await (const o of client(MatchObservation).where({ eventUuid: { $eq: event.eventUuid }, teamNumber: { $eq: team } }).asyncIter()) {
  console.log("taps:", (o.tapSeconds ?? []).map((s, i) => `${Math.round(Number(s))}${String(o.tapKinds?.[i] ?? "?")[0]}${o.tapCounts?.[i] ?? ""}`).join(" "));
}
