// Scouting carried into an event from our earlier ones, so its forecasts start with data. A team's carried figure is
// its scouted points per match in our replay of its best match (LBTOP10), when it has one: every top robot then starts
// from the same kind of figure. A team with no replay scouted uses the most recent real event of ours it was scouted
// at. The WA Scrimmage (LBSCRIM) is ours but its matches were real, so it counts as real. A best match reads high, so
// a replay figure is not grown (see CARRY_GROWTH in opr.ts). How the figure is blended with this event's scouting is
// in `strengths` (scouted.ts).
import type { EventRow, TeamsTab } from "../shared/api";
import { SEASON_DAYS } from "./api";
import { CARRY_GROWTH } from "./opr";
import { CARRY_WEIGHT } from "./scouted";

// `name` is what the screens call the event ("from WA Scrimmage"): its name, or its code when the name is long.
// `replay` marks a figure that strengths do not grow (see CARRY_GROWTH in opr.ts): one from a replay event, or one
// with practice runs in it. `weight` is how many matches' worth of scouting the figure counts as at the event
// (CARRY_WEIGHT when not set).
export type Carried = { points: number; low: number; high: number; matches: number; code: string; name: string; replay: boolean; weight?: number };
type Dated = Pick<EventRow, "eventUuid" | "eventCode" | "eventName" | "dateStart">;
type ScoutedTeam = Pick<TeamsTab["teams"][number], "teamNumber" | "matches" | "points" | "pointsLow" | "pointsHigh">;

const at = (e: Dated) => (e.dateStart ? Date.parse(e.dateStart) : NaN);
// Our events that replay other events' best matches (LBTOP10, and LBBEST and LBTOP before it).
export const REPLAY = /^LB(TOP|BEST)/i;
const madeUp = (e: Dated) => REPLAY.test(e.eventCode);
// Our events of practice runs at the event itself (LBCMPPRAC, AUCMP's practice slots): the same robot on the same
// day, so each run counts like a match scouted at the event (see carryScouting).
export const PRACTICE = /^LB\w*PRAC/i;
const practice = (e: Dated) => PRACTICE.test(e.eventCode);
const NAME_MAX = 20;
export const shortName = (e: Pick<Dated, "eventCode" | "eventName">) => (e.eventName && e.eventName.length <= NAME_MAX ? e.eventName : e.eventCode);

// Which of our events this event carries scouting from: those that began before it, within the season. A replay
// carries nothing in (it is not an event to forecast). A practice event is not a source: the functions read its
// reports into its own event as practice matches (PRACTICE_OF in scout-functions' load.ts), so they are already in
// that event's scouting, counted match for match, and carrying them too would count them twice.
export function carrySources<T extends Dated>(event: Dated | undefined, all: T[]): T[] {
  const t = event ? at(event) : NaN;
  if (!event || madeUp(event) || !Number.isFinite(t)) return [];
  return all.filter((e) => e.eventUuid !== event.eventUuid && !PRACTICE.test(e.eventCode) && at(e) < t && at(e) >= t - SEASON_DAYS * 86_400_000);
}

// Teams whose earlier scouted points are never carried, so they start from OPR until they are scouted here (5 Dec,
// Sean). 29550, our own robot: rebuilt since the qualifier and the scrimmage. 11146 Barker Redbacks: its one report is
// of a match where it stopped for the last 30 seconds; the report is kept (not VOID) for its heatmap and cycles.
export const NOT_CARRIED = [29550, 11146];

// Each team's carried figure from the sources' scouting: real events first and replays after, each oldest first, a
// later one replacing an earlier one. So a replay wins where the team was scouted in one, and otherwise the most
// recent real event. A team scouted in none has no entry.
// Practice runs come last and are not replaced or dropped: each run counts as one match, so a team's figure becomes
// (earlier figure × its weight + practice points) / (its weight + practice runs), the earlier figure grown first when
// it is from a real event, and the result is not grown again. A team with only practice runs has their average,
// counted as that many matches. NOT_CARRIED does not apply to practice: it is the robot the team brought.
export function carryScouting(all: { event: Dated; teams: ScoutedTeam[] }[]): Map<number, Carried> {
  const sources = all.filter((s) => !practice(s.event));
  const order = [...sources].sort((a, b) => Number(madeUp(a.event)) - Number(madeUp(b.event)) || at(a.event) - at(b.event) || a.event.eventCode.localeCompare(b.event.eventCode));
  const out = new Map<number, Carried>();
  order.forEach(({ event, teams }) => teams.forEach((t) => {
    if (!(t.matches > 0) || !Number.isFinite(t.points) || NOT_CARRIED.includes(t.teamNumber)) return;
    out.set(t.teamNumber, {
      points: t.points, low: t.pointsLow ?? t.points, high: t.pointsHigh ?? t.points, matches: t.matches,
      code: event.eventCode, name: shortName(event), replay: madeUp(event),
    });
  }));
  all.filter((s) => practice(s.event)).sort((a, b) => at(a.event) - at(b.event)).forEach(({ event, teams }) => teams.forEach((t) => {
    if (!(t.matches > 0) || !Number.isFinite(t.points)) return;
    const before = out.get(t.teamNumber);
    const w = before ? before.weight ?? CARRY_WEIGHT : 0, grow = before && !before.replay ? CARRY_GROWTH : 1;
    const low = t.pointsLow ?? t.points, high = t.pointsHigh ?? t.points;
    out.set(t.teamNumber, {
      points: ((before ? before.points * grow * w : 0) + t.points * t.matches) / (w + t.matches),
      low: before ? Math.min(before.low * grow, low) : low, high: before ? Math.max(before.high * grow, high) : high,
      matches: t.matches, code: event.eventCode, name: shortName(event), replay: true, weight: w + t.matches,
    });
  }));
  return out;
}

// Reads the scouting of every source event and works out the carried figures. An event whose read fails is left out.
export async function readCarried(teamsTab: (eventUuid: string) => Promise<TeamsTab>, event: Dated | undefined, all: Dated[]): Promise<Map<number, Carried>> {
  const sources = carrySources(event, all);
  const read = await Promise.all(sources.map((e) => teamsTab(e.eventUuid).then((r) => ({ event: e, teams: r.teams }), () => null)));
  return carryScouting(read.filter((r): r is NonNullable<typeof r> => r != null));
}
