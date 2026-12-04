// Read-only: an event's scouted teams by cycle time, with the accuracy figure the strategy app's Event table shows
// (pieces scored each cycle out of a full load of 4). Run from scout-app/ with the token loaded:
//   set -a; . ~/.config/lebob-foundry.env; set +a; node scripts/cycle-ranks.mjs <event code>
import { createClient } from "@osdk/client";
import { $ontologyRid, Event, teamCycles } from "@lebob-scout/sdk";

const token = process.env.FOUNDRY_TOKEN;
if (!token) throw new Error("FOUNDRY_TOKEN is not set");
const client = createClient("https://lebob.euw-3.palantirfoundry.co.uk", $ontologyRid, async () => token);
const code = String(process.argv[2]).toUpperCase();
let event;
for await (const e of client(Event).where({ eventCode: { $eq: code } }).asyncIter()) event = e;
if (!event) throw new Error(`No event ${code}`);
const answer = await client(teamCycles).executeFunction({ eventUuid: event.eventUuid });
const teams = (Array.isArray(answer) ? answer : answer.teams ?? []).filter((t) => t.seconds != null || t.piecesPerCycle != null);
teams.sort((a, b) => (a.seconds ?? Infinity) - (b.seconds ?? Infinity));
for (const t of teams) {
  const accuracy = t.piecesPerCycle == null ? "–" : `${Math.round(Math.min(1, t.piecesPerCycle / 4) * 100)}%`;
  console.log(`${t.teamNumber} | matches ${t.matches} | cycles/match ${t.cyclesPerMatch?.toFixed(1)} | cycle ${t.seconds?.toFixed(1) ?? "–"} s | pieces/cycle ${t.piecesPerCycle?.toFixed(2) ?? "–"} | accuracy ${accuracy}`);
}
