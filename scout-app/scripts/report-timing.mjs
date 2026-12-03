// Read-only: the timing fields of the newest match reports (when the timer started, when each tap was made, when the
// report was saved), to look for timing problems. Run from scout-app/ with the token loaded:
//   set -a; . ~/.config/lebob-foundry.env; set +a; node scripts/report-timing.mjs [how many]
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
for (const o of rows.slice(0, Number(process.argv[2] ?? 6))) {
  const secs = (o.tapSeconds ?? []).map(Number);
  const kinds = o.tapKinds ?? [];
  const gaps = secs.slice(1).map((s, i) => s - secs[i]);
  console.log(JSON.stringify({
    event: events.get(o.eventUuid) ?? o.eventUuid, match: `${o.matchType} ${o.matchNumber}`, team: o.teamNumber, label: o.label,
    timerStartedAt: o.timerStartedAt, createdAt: o.createdAt, updatedAt: o.updatedAt,
    savedAfterTimerSeconds: o.timerStartedAt && o.createdAt ? Math.round((Date.parse(o.createdAt) - Date.parse(o.timerStartedAt)) / 1000) : null,
    taps: secs.length, firstTap: secs[0] ?? null, lastTap: secs.at(-1) ?? null, outOfOrder: gaps.filter((g) => g < 0).length,
    after150s: secs.filter((s) => s > 150).length, negative: secs.filter((s) => s < 0).length,
    kinds: Object.entries(kinds.reduce((a, k) => ({ ...a, [k]: (a[k] ?? 0) + 1 }), {})).map(([k, n]) => `${k}:${n}`).join(" "),
    seconds: secs.map((s) => Math.round(s)).join(","),
  }));
}
