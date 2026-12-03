// Read-only: every match of one event with its start times and alliances, to find a match in the event's video.
// Run from scout-app/ with the token loaded:
//   set -a; . ~/.config/lebob-foundry.env; set +a; node scripts/match-times.mjs <event code>
import { createClient } from "@osdk/client";
import { $ontologyRid, Event, Match, Presence } from "@lebob-scout/sdk";

const token = process.env.FOUNDRY_TOKEN;
if (!token) throw new Error("FOUNDRY_TOKEN is not set");
const client = createClient("https://lebob.euw-3.palantirfoundry.co.uk", $ontologyRid, async () => token);
const code = String(process.argv[2]).toUpperCase();
let event;
for await (const e of client(Event).where({ eventCode: { $eq: code } }).asyncIter()) event = e;
if (!event) throw new Error(`No event ${code}`);
const rows = [];
for await (const m of client(Match).where({ eventUuid: { $eq: event.eventUuid } }).asyncIter()) rows.push(m);
rows.sort((a, b) => String(a.actualTime ?? a.scheduledTime).localeCompare(String(b.actualTime ?? b.scheduledTime)));
for (const m of rows) {
  const sides = { red: [], blue: [] };
  for await (const p of client(Presence).where({ matchUuid: { $eq: m.matchUuid } }).asyncIter()) (sides[p.alliance] ??= []).push(p.teamNumber);
  console.log([m.matchType, m.series ?? "", m.matchNumber, "actual", m.actualTime ?? "-", "red", sides.red.join("+"), m.redScore ?? "", "blue", sides.blue.join("+"), m.blueScore ?? ""].join(" "));
}
