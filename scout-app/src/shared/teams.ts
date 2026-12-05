import type { Coverage, CoverageCell, CoverageRow } from "./api";
import type { Target } from "./observation";
import { storedMs } from "./reportTime";

const PLAYED_RULE: Record<string, string> = {
  times: "A match counts as played once it is scouted or its start time passes.",
  scouted: "The schedule has no start times, so matches up to the last one anyone scouted count as played.",
  none: "No schedule for this event yet.",
};

// "Australia/Sydney" reads as "Sydney time".
export const zoneLabel = (timeZone: string) => `${(timeZone.split("/").pop() ?? timeZone).replace(/_/g, " ")} time`;

// The line under the status tiles: the event, how the figures decide a match is played, and whose clock the times are on.
export const noteLine = (eventName: string, playedBy: string, timeZone?: string) =>
  [eventName, PLAYED_RULE[playedBy], timeZone && `Times are ${zoneLabel(timeZone)}.`].filter(Boolean).join(" · ");

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// A moment's day, weekday and clock in a time zone (the phone's own when none is given).
function inZone(ms: number, timeZone?: string) {
  if (!timeZone) {
    const d = new Date(ms);
    return { day: d.toDateString(), weekday: DAYS[d.getDay()], hours: d.getHours(), minutes: d.getMinutes() };
  }
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "numeric", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(ms).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, weekday: p.weekday, hours: Number(p.hour), minutes: Number(p.minute) };
}

// A time on the event's clock (the phone's with no zone); with the short weekday in front when it is not on the same
// day as `now`. Empty when there is no time or it can't be read.
export const clockTime = (iso: string, now: number, timeZone?: string) => {
  const ms = storedMs(iso);
  if (Number.isNaN(ms)) return "";
  const t = inZone(ms, timeZone);
  const day = t.day === inZone(now, timeZone).day ? "" : `${t.weekday} `;
  return `${day}${t.hours % 12 || 12}:${String(t.minutes).padStart(2, "0")} ${t.hours < 12 ? "am" : "pm"}`;
};

// The coverage card's summary, from the counts the function gives.
export const coverageLine = (c: Coverage) =>
  `${c.have} of ${c.slots} robot-matches have a report · ${c.slots - c.have} missing · ${c.duplicates} with more than one`
  + (c.strays > 0 ? ` · ${c.strays} for a team not in that match (check team numbers)` : "")
  + (c.unscheduled > 0 ? ` · ${c.unscheduled} for matches not in the schedule` : "");

// "Only matches with gaps": played matches where some robot has no report or more than one.
export const gapRows = (rows: CoverageRow[]) => rows.filter((r) => r.played && r.cells.some((c) => c.reports !== 1));

const isMatchType = (x: string): x is Target["matchType"] => x === "qualification" || x === "playoff";
const isAlliance = (x: string): x is Target["alliance"] => x === "red" || x === "blue";

// The set-up target for a cell; null when the match type or alliance is one set-up does not know.
export function cellTarget(eventUuid: string, row: CoverageRow, cell: CoverageCell): Target | null {
  const { matchType } = row, { alliance } = cell;
  if (!isMatchType(matchType) || !isAlliance(alliance)) return null;
  return {
    eventUuid, matchUuid: row.matchUuid || null, presenceUuid: cell.presenceUuid || null, teamUuid: cell.teamUuid || null,
    matchNumber: row.matchNumber, matchType, teamNumber: cell.teamNumber, alliance,
  };
}

// The cell's accessible name; "scout this robot" only when a tap opens set-up.
// `scouts`: who the roster sets down for the robot, when the event has one.
export const cellName = (row: CoverageRow, c: CoverageCell, tappable = true, scouts: string[] = []) =>
  `${row.label}, ${c.alliance}, ${c.teamNumber} ${c.name}, ${c.reports ? `${c.reports} report${c.reports === 1 ? "" : "s"}` : "no report"}${scouts.length ? `, assigned to ${scouts.join(" and ")}` : ""}${tappable ? ", scout this robot" : ""}`;
