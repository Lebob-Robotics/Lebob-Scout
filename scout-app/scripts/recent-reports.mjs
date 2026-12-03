// Read-only: the newest match reports, and which event each sits under. Run from scout-app/ with the token loaded:
//   set -a; . ~/.config/lebob-foundry.env; set +a; node scripts/recent-reports.mjs [how many]
import { createClient } from "@osdk/client";
import { $ontologyRid, Event, MatchObservation } from "@lebob-scout/sdk";

const token = process.env.FOUNDRY_TOKEN;
if (!token) throw new Error("FOUNDRY_TOKEN is not set");
const client = createClient("https://lebob.euw-3.palantirfoundry.co.uk", $ontologyRid, async () => token);

const events = new Map();
for await (const e of client(Event).where({ ourEvent: { $eq: true } }).asyncIter()) events.set(e.eventUuid, e.eventCode);
const rows = [];
for await (const o of client(MatchObservation).asyncIter()) rows.push(o);
rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
const byEvent = {};
rows.forEach((o) => { const k = events.get(o.eventUuid) ?? o.eventUuid; byEvent[k] = (byEvent[k] ?? 0) + 1; });
console.log("reports by event:", JSON.stringify(byEvent));
for (const o of rows.slice(0, Number(process.argv[2] ?? 15))) {
  console.log([String(o.createdAt).slice(0, 16), events.get(o.eventUuid) ?? o.eventUuid, o.matchType, o.matchNumber, `team ${o.teamNumber}`, o.alliance, o.label ?? ""].join(" | "));
}
