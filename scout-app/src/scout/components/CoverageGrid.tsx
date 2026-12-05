import type { Coverage, CoverageCell } from "../../shared/api";
import type { Target } from "../../shared/observation";
import { assigned, type Roster, scoutLine, scoutNames, scoutRows } from "../../shared/roster";
import { cellName, cellTarget, coverageLine, gapRows } from "../../shared/teams";

const mark = (n: number) => (n === 0 ? "–" : n === 1 ? "✓" : `×${n}`);
const tone = (c: CoverageCell) => (c.reports === 0 ? "gap" : c.reports === 1 ? "ok" : "plain");

// One row per match, cells as given (red first, by station). Matches to come are muted and still open set-up.
// The grid scrolls sideways inside the card when the robots do not fit.
// With a roster (see roster.ts) each cell names the scout set down for that robot, and the scout buttons keep only
// one scout's matches, marking their robots.
export function CoverageGrid({ coverage, eventUuid, gapsOnly, onGapsOnly, onScout, roster, scout = "", onPickScout }: {
  coverage: Coverage;
  eventUuid: string;
  gapsOnly: boolean;
  onGapsOnly(on: boolean): void;
  onScout(target: Target): void;
  roster?: Roster;
  scout?: string;
  onPickScout?(name: string): void;
}) {
  if (!coverage.rows.length) return <p>No schedule for this event yet.</p>;
  const names = scoutNames(roster, coverage.rows), who = names.includes(scout) ? scout : "";
  const gaps = gapsOnly ? gapRows(coverage.rows) : coverage.rows;
  const rows = who ? scoutRows(roster, gaps, who) : gaps;
  const width = Math.max(...coverage.rows.map((r) => r.cells.length));
  return (
    <>
      <p className="caption keep">{coverageLine(coverage)}</p>
      <button type="button" aria-pressed={gapsOnly} onClick={() => onGapsOnly(!gapsOnly)}>Only matches with gaps</button>
      {names.length > 0 && (
        <>
          <div className="filters" role="group" aria-label="Scout">
            {["", ...names].map((n) => (
              <button key={n} type="button" aria-pressed={who === n} onClick={() => onPickScout?.(n)}>{n || "All scouts"}</button>
            ))}
          </div>
          {who && <p className="caption keep">{scoutLine(roster, coverage.rows, who)}</p>}
        </>
      )}
      {rows.length ? (
        <div className="coverage" style={{ gridTemplateColumns: `2.25rem repeat(${width}, minmax(3.5rem, 1fr))` }}>
          {rows.map((row) => (
            <div key={row.matchUuid || row.label} className={row.played ? "cov-row" : "cov-row later"}>
              <span className="cov-label">{row.label}</span>
              {row.cells.map((c, i) => {
                const target = cellTarget(eventUuid, row, c), scouts = assigned(roster, row, c.teamNumber);
                return (
                  <button
                    key={c.presenceUuid || i}
                    type="button"
                    className={`cov-cell ${c.alliance} ${row.played ? tone(c) : ""}${who && scouts.includes(who) ? " mine" : ""}`}
                    aria-label={cellName(row, c, target !== null, scouts)}
                    disabled={!target}
                    onClick={() => target && onScout(target)}
                  >
                    <span>{c.teamNumber} <b>{mark(c.reports)}</b></span>
                    <small>{c.name}</small>
                    {scouts.length > 0 && <small className="cov-scout">{scouts.join(" + ")}</small>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      ) : (
        <p>{who ? (gapsOnly ? `No gaps in ${who}'s matches played so far.` : `No matches for ${who}.`) : "No gaps in the matches played so far."}</p>
      )}
    </>
  );
}
