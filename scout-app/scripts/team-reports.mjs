// Read-only: every report for one team at one event, tap by tap (time, kind, count, square), to compare two scouts'
// reports of the same match. Run from scout-app/ with the token loaded:
//   set -a; . ~/.config/lebob-foundry.env; set +a; node scripts/team-reports.mjs <event code> <team>
import { createClient } from "@osdk/client";
import { $ontologyRid, Event, MatchObservation, teamsTab } from "@lebob-scout/sdk";

const token = process.env.FOUNDRY_TOKEN;
if (!token) throw new Error("FOUNDRY_TOKEN is not set");
const client = createClient("https://lebob.euw-3.palantirfoundry.co.uk", $ontologyRid, async () => token);
const [code, team] = [String(process.argv[2]).toUpperCase(), Number(process.argv[3])];
let event;
for await (const e of client(Event).where({ eventCode: { $eq: code } }).asyncIter()) event = e;
if (!event) throw new Error(`No event ${code}`);
const rows = [];
for await (const o of client(MatchObservation).where({ eventUuid: { $eq: event.eventUuid }, teamNumber: { $eq: team } }).asyncIter()) rows.push(o);
rows.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
const tab = await client(teamsTab).executeFunction({ eventUuid: event.eventUuid });
const t = tab.teams.find((x) => x.teamNumber === team);
console.log("teams tab:", JSON.stringify({ points: t?.points, matches: t?.matches, twice: t?.twice, matchPoints: t?.matchPoints }));
const points = new Map((t?.reports ?? []).map((r) => [r.observationId, r]));
for (const o of rows) {
  const p = points.get(o.observationId);
  console.log(`\n${o.label} | ${o.scoutName} | sent ${o.createdAt} | alliance ${o.alliance} | start ${o.startSquare} wall ${o.startWallPos} | notes ${JSON.stringify(o.notes)}`);
  console.log("  flags:", JSON.stringify({ autoLeave: o.autoLeave, autoPark: o.autoPark, teleopPark: o.teleopPark, brokeDown: o.brokeDown, minorFouls: o.minorFouls, majorFouls: o.majorFouls, driverSkill: o.driverSkill, robotSpeed: o.robotSpeed }));
  console.log("  points:", p ? JSON.stringify({ auto: p.autoPoints, teleop: p.teleopPoints, park: p.parkPoints, autoScored: p.autoScored, teleopScored: p.teleopScored, cycles: p.cycles, cycleSeconds: p.cycleSeconds }) : "not counted (VOID or stray)");
  const secs = o.tapSeconds ?? [], kinds = o.tapKinds ?? [], counts = o.tapCounts ?? [], squares = o.tapSquares ?? [];
  console.log("  taps:", secs.map((s, i) => `${Math.round(Number(s))}s ${kinds[i] === "shoot" ? `SHOOT x${counts[i]}` : "intake"} ${squares[i]}`).join(" | "));
  console.log("  auto path:", o.autoPathPoints ?? "none");
}
