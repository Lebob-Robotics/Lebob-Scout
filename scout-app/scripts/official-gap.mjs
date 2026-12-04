// Read-only: how far our scouting is from the official scores at one event. For every alliance whose two robots both
// have a report for the match, the two robots' scouted points (a robot's several reports averaged) are set against
// the official breakdown, phase by phase, with foul points left out. Official breakdowns come from ftcscout's public
// API; only the event code is sent to it. Run from scout-app/ with the token loaded:
//   set -a; . ~/.config/lebob-foundry.env; set +a; node scripts/official-gap.mjs <event code>
// A Hive starts with 3 nectar no robot scored, worth 3 pieces (8 points at the app's 20 / 7.5 a piece): the auto gap
// is printed as it is and with those 8 points taken off the official figure.
import { createClient } from "@osdk/client";
import { $ontologyRid, Event, teamsTab } from "@lebob-scout/sdk";

const NECTAR = 3 * (20 / 7.5);
const token = process.env.FOUNDRY_TOKEN;
if (!token) throw new Error("FOUNDRY_TOKEN is not set");
const client = createClient("https://lebob.euw-3.palantirfoundry.co.uk", $ontologyRid, async () => token);
const code = String(process.argv[2]).toUpperCase();
let event;
for await (const e of client(Event).where({ eventCode: { $eq: code } }).asyncIter()) event = e;
if (!event) throw new Error(`No event ${code}`);
const season = new Date(event.dateStart).getUTCFullYear();
const official = await (await fetch(`https://api.ftcscout.org/rest/v1/events/${season}/${code}/matches`)).json();
const tab = await client(teamsTab).executeFunction({ eventUuid: event.eventUuid });

// team → "qualification 12" → its reports
const reports = new Map();
for (const t of tab.teams) for (const r of t.reports ?? []) {
  const key = `${t.teamNumber} ${r.matchType} ${r.matchNumber}`;
  reports.set(key, [...(reports.get(key) ?? []), r]);
}
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs) => (xs.length < 2 ? 0 : Math.sqrt(xs.reduce((a, x) => a + (x - mean(xs)) ** 2, 0) / (xs.length - 1)));
const f = (x) => (x >= 0 ? "+" : "") + x.toFixed(1);

const rows = [];
for (const m of official) {
  const [type, number] = m.tournamentLevel === "Quals" ? ["qualification", m.id] : ["playoff", m.series];
  for (const side of ["Red", "Blue"]) {
    const s = m.scores?.[side.toLowerCase()];
    const teams = (m.teams ?? []).filter((t) => t.alliance === side).map((t) => t.teamNumber);
    const theirs = teams.map((t) => reports.get(`${t} ${type} ${number}`));
    if (!s || teams.length !== 2 || theirs.some((r) => !r)) continue;
    const sum = (pick) => theirs.reduce((a, rs) => a + mean(rs.map(pick)), 0);
    const auto = sum((r) => r.autoPoints), teleop = sum((r) => r.teleopPoints), park = sum((r) => r.parkPoints);
    rows.push({
      label: `${type === "qualification" ? "Q" : "P"}${number} ${side.toLowerCase()} ${teams.join("+")}`,
      auto: auto - s.autoPoints, autoNectar: auto - (s.autoPoints - NECTAR),
      teleop: teleop - (s.dcPoints - s.dcParkPoints), park: park - s.dcParkPoints,
      total: auto + teleop + park - s.totalPointsNp, totalNectar: auto + teleop + park - (s.totalPointsNp - NECTAR), officialTotal: s.totalPointsNp,
    });
  }
}
console.log(`${code}: ${rows.length} alliances with both robots scouted (scouted minus official, points)`);
for (const r of rows) console.log(`${r.label.padEnd(28)} official ${String(r.officialTotal).padStart(3)} | auto ${f(r.auto)} (nectar off ${f(r.autoNectar)}) | teleop ${f(r.teleop)} | park ${f(r.park)} | total ${f(r.total)} (nectar off ${f(r.totalNectar)})`);
if (rows.length) for (const k of ["auto", "autoNectar", "teleop", "park", "total", "totalNectar"]) {
  const xs = rows.map((r) => r[k]).sort((a, b) => a - b);
  console.log(`${k.padEnd(12)} mean ${f(mean(xs))} | median ${f(xs[Math.floor(xs.length / 2)])} | sd ${sd(xs).toFixed(1)}`);
}
