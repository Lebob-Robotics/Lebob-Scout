// Scouting carried into an event from our earlier ones, so its forecasts start with data. A team's carried figure is
// its scouted points per match in our replay of its best match (LBTOP10), when it has one: every top robot then starts
// from the same kind of figure. A team with no replay scouted uses the most recent real event of ours it was scouted
// at. The WA Scrimmage (LBSCRIM) is ours but its matches were real, so it counts as real. A best match reads high, so
// a replay figure is not grown (see CARRY_GROWTH in opr.ts). How the figure is blended with this event's scouting is
// in `strengths` (scouted.ts).
import type { EventRow, TeamsTab } from "../shared/api";
import { SEASON_DAYS } from "./api";

// `name` is what the screens call the event ("from WA Scrimmage"): its name, or its code when the name is long.
// `replay` marks a figure from a replay event: strengths do not grow it (see CARRY_GROWTH in opr.ts).
export type Carried = { points: number; low: number; high: number; matches: number; code: string; name: string; replay: boolean };
type Dated = Pick<EventRow, "eventUuid" | "eventCode" | "eventName" | "dateStart">;
type ScoutedTeam = Pick<TeamsTab["teams"][number], "teamNumber" | "matches" | "points" | "pointsLow" | "pointsHigh">;

const at = (e: Dated) => (e.dateStart ? Date.parse(e.dateStart) : NaN);
// Our events that replay other events' best matches (LBTOP10, and LBBEST and LBTOP before it).
export const REPLAY = /^LB(TOP|BEST)/i;
const madeUp = (e: Dated) => REPLAY.test(e.eventCode);
const NAME_MAX = 20;
export const shortName = (e: Pick<Dated, "eventCode" | "eventName">) => (e.eventName && e.eventName.length <= NAME_MAX ? e.eventName : e.eventCode);

// Which of our events this event carries scouting from: those that began before it, within the season. A replay
// carries nothing in (it is not an event to forecast).
export function carrySources<T extends Dated>(event: Dated | undefined, all: T[]): T[] {
  const t = event ? at(event) : NaN;
  if (!event || madeUp(event) || !Number.isFinite(t)) return [];
  return all.filter((e) => e.eventUuid !== event.eventUuid && at(e) < t && at(e) >= t - SEASON_DAYS * 86_400_000);
}

// Teams whose earlier scouted points are never carried, so they start from OPR until they are scouted here (5 Dec,
// Sean). 29550, our own robot: rebuilt since the qualifier and the scrimmage. 11146 Barker Redbacks: its one report is
// of a match where it stopped for the last 30 seconds; the report is kept (not VOID) for its heatmap and cycles.
export const NOT_CARRIED = [29550, 11146];

// Each team's carried figure from the sources' scouting: real events first and replays after, each oldest first, a
// later one replacing an earlier one. So a replay wins where the team was scouted in one, and otherwise the most
// recent real event. A team scouted in none has no entry.
export function carryScouting(sources: { event: Dated; teams: ScoutedTeam[] }[]): Map<number, Carried> {
  const order = [...sources].sort((a, b) => Number(madeUp(a.event)) - Number(madeUp(b.event)) || at(a.event) - at(b.event) || a.event.eventCode.localeCompare(b.event.eventCode));
  const out = new Map<number, Carried>();
  order.forEach(({ event, teams }) => teams.forEach((t) => {
    if (!(t.matches > 0) || !Number.isFinite(t.points) || NOT_CARRIED.includes(t.teamNumber)) return;
    out.set(t.teamNumber, {
      points: t.points, low: t.pointsLow ?? t.points, high: t.pointsHigh ?? t.points, matches: t.matches,
      code: event.eventCode, name: shortName(event), replay: madeUp(event),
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
