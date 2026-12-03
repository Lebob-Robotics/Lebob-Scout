// Read-only: one of our events as Foundry has it now (name, matches, team list) and its scouted teams.
// Run from scout-app/ with the token loaded:
//   set -a; . ~/.config/lebob-foundry.env; set +a; node scripts/event-check.mjs [event code]
import { createClient } from "@osdk/client";
import { $ontologyRid, Event, Match, Participation, teamsTab } from "@lebob-scout/sdk";

const token = process.env.FOUNDRY_TOKEN;
if (!token) throw new Error("FOUNDRY_TOKEN is not set");
const client = createClient("https://lebob.euw-3.palantirfoundry.co.uk", $ontologyRid, async () => token);
const code = (process.argv[2] ?? "LBTOP10").toUpperCase();
const all = async (rows) => { const out = []; for await (const r of rows) out.push(r); return out; };

const [event] = await all(client(Event).where({ eventCode: { $eq: code } }).asyncIter());
if (!event) throw new Error(`No event ${code}`);
const matches = await all(client(Match).where({ eventUuid: { $eq: event.eventUuid } }).asyncIter());
const teams = (await all(client(Participation).where({ eventUuid: { $eq: event.eventUuid } }).asyncIter())).map((p) => p.teamNumber).sort((a, b) => a - b);
const tab = await client(teamsTab).executeFunction({ eventUuid: event.eventUuid });
console.log(JSON.stringify({ code, name: event.eventName, dateStart: event.dateStart, matches: matches.length, teams: teams.length }));
console.log("team list:", teams.join(", "));
console.log("scouted:", tab.teams.filter((t) => t.matches > 0).map((t) => `${t.teamNumber} (${t.matches} match${t.matches === 1 ? "" : "es"}, ${Math.round(t.points * 10) / 10} pts)`).join(", ") || "none");
