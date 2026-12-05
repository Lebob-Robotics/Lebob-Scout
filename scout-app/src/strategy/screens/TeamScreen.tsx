import { useEffect, useState, type ReactNode } from "react";
import { clockTime } from "../../shared/teams";
import { breakageLine, pitLines } from "../../shared/teamsView";
import type { Ctx } from "../StrategyApp";
import {
  PUBLIC_PAGE,
  likely, one, pct, pointsTitle, rangeText, scoutMoreTiles, scoutTiles, scoutedMatchPoints, scoutingFirst, sideOf, teamCells, tipsPerMatch,
  whole, winChance,
  type Measure, type Side,
} from "../logic";
import { Dropdown } from "../../shared/components/Dropdown";
import { AutoPaths, AutoRoutines, Card, HeatField, PtsFig, RangeBar, RatingChart, Switch, TeamName, Tiles, Waiting } from "../parts";
import { CyclesCard } from "../CyclesCard";
import { RobotPhotoStrip } from "../../shared/components/PitPhotos";
import { usePitPhotoIds } from "../../shared/usePitPhotoIds";
import type { HeatField as FieldView } from "../settings";

const MEASURES: [Measure, string][] = [["auto", "Auto scored"], ["teleop", "Teleop scored"], ["pickedUp", "Picked up"]];
const FIELDS: [FieldView, string][] = [["full", "Full field"], ["half", "Half field"]];

// One team: its OPR (from this event's official scores) and how it moved, what the scouts saw, where it plays, and
// its matches.
export function TeamScreen({ ctx, team, onTeam }: { ctx: Ctx; team: number; onTeam(team: number): void }) {
  const { model, labels, scale } = ctx;
  const [measure, setMeasure] = useState<Measure>(ctx.settings.measure);
  const half = ctx.settings.heatField === "half";
  const row = model.teams.find((r) => r.teamNumber === team);
  const opr = row?.opr ?? null;
  const range = opr == null ? null : likely(opr, row!.oprSe);
  const proj = model.projections.find((p) => p.teamNumber === team);
  const profile = ctx.profile(team);
  const points = ctx.points(team);
  const history = model.history.filter((h) => h.teamNumber === team);
  const start = model.starts.get(team);
  const map = ctx.maps.state === "ok" ? ctx.maps.data.find((m) => m.teamNumber === team) : undefined;
  const matches = model.forecasts.filter((f) => sideOf(f, team));
  const teams = [...model.teams].sort((a, b) => a.teamNumber - b.teamNumber);
  const [now] = useState(() => Date.now());

  // A breakage button brought us here: show the Breakages card.
  const ask = ctx.breakageAsk;
  useEffect(() => {
    if (ask && ctx.takeBreakageAsk()) requestAnimationFrame(() => document.getElementById("breakages")?.scrollIntoView({ block: "start" }));
  }, [ask, ctx]);

  const scouted = (body: () => ReactNode) =>
    ctx.scouting.state !== "ok" ? <Waiting load={ctx.scouting} what="the scouting figures" retry={ctx.retryScouting} /> : body();

  return (
    <div className="strategy-screen">
      <div className="cols">
        <div className="col">
          <Card title="Team" keepControl control={(
            <Dropdown label="Team" value={String(team)} onChange={(v) => onTeam(Number(v))}
              items={teams.map((r) => ({ value: String(r.teamNumber), label: String(r.teamNumber), sub: r.teamName }))} />
          )}>
            <Tiles tiles={[
              ["OPR", opr != null ? <RangeBar value={opr} low={range?.low ?? opr} high={range?.high ?? opr} max={scale.rating}
                title={range ? `${rangeText(range.low, range.high)} likely` : ""} /> : "–"],
              ...(start ? [[`OPR at ${start.event}`, one(start.opr)]] as [string, string][] : []),
              ["points / match", points ? <RangeBar value={points.value} low={points.low} high={points.high} max={scale.points} title={pointsTitle(points)} grey={points.official || !!points.from} note={points.from && `from ${points.from}`} /> : "–"],
              ["tips / match", one(tipsPerMatch(row?.hiveRating ?? null))],
              ["real rank", whole(proj?.rankNow)],
              ["times scouted", profile ? String(profile.matches) : "–"],
              ...(PUBLIC_PAGE ? [] : [["pit report", profile ? (profile.pits.length ? "Yes" : "No") : "–"]] as [string, string][]),
              ["breakages", !profile ? "–" : PUBLIC_PAGE ? String(profile.breakages.length)
                : <button type="button" className="tile-link" onClick={() => ctx.openBreakages(team)}>{profile.breakages.length}</button>],
            ]} />
          </Card>

          <Card title="OPR">
            <RatingChart points={history} />
            <p className="caption">{start
              ? `Starts from its OPR at ${start.event} and moves to this event's scores as matches are played. The band is how sure the fit is.`
              : "No earlier event this season: fitted on this event's scores once it has played. The band is how sure the fit is."}</p>
          </Card>

          <Card title="Scouting">
            {scouted(() => (!profile || !profile.matches ? <p>Nothing scouted yet.</p> : <Tiles tiles={[...scoutTiles(profile), ...scoutMoreTiles(profile)]} />))}
            {!PUBLIC_PAGE && profile && profile.pits.length > 0 && (
              <div className="team-notes">
                <h3>Pit</h3>
                {profile.pits.map((p) => <div key={p.pitReportId} className="note-block">{pitLines(p).map((l, i) => <p key={i}>{l}</p>)}</div>)}
              </div>
            )}
          </Card>

          {/* The public strategy page (build mode "public", lebob.com.au/strategy) shows no scout notes at all. */}
          {import.meta.env.MODE !== "public" && (
            <Card title="Scout notes">
              {scouted(() => (!profile?.notes.length ? <p>No scout notes yet.</p> : (
                <ul className="note-list">
                  {profile.notes.map((n, i) => (
                    <li key={i} className="note-block">
                      <p>{[n.label, n.scoutName, clockTime(n.createdAt, now, ctx.timeZone)].filter(Boolean).join(" · ")}</p>
                      {n.autoNotes && <p>Auto: {n.autoNotes}</p>}
                      {n.notes && <p>{n.notes}</p>}
                    </li>
                  ))}
                </ul>
              )))}
            </Card>
          )}

          {!PUBLIC_PAGE && (
          <Card title="Breakages" id="breakages" openKey={ctx.breakageAsk}>
            {scouted(() => (!profile?.breakages.length ? <p>No breakages reported.</p> : (
              <ul className="note-list">
                {profile.breakages.map((b) => {
                  const at = clockTime(b.createdAt, now, ctx.timeZone);
                  return <li key={b.breakageId} className="note-block"><p>{breakageLine(b)}</p>{b.notes && <p>{b.notes}</p>}{at && <p>{at}</p>}</li>;
                })}
              </ul>
            )))}
          </Card>
          )}
        </div>

        <div className="col">
          {!PUBLIC_PAGE && <RobotCard ctx={ctx} team={team} pitReportIds={profile?.pits.map((p) => p.pitReportId) ?? []} />}
          <Card title="Heatmap" control={ctx.maps.state === "ok" && <>
            <Switch label="Measure" value={measure} options={MEASURES} onChange={setMeasure} />
            <Switch label="Field" value={ctx.settings.heatField} options={FIELDS} onChange={(v) => ctx.changeSettings({ heatField: v })} />
          </>}>
            {ctx.maps.state !== "ok" ? <Waiting load={ctx.maps} what="the heatmaps" retry={ctx.retryMaps} /> : <>
              <HeatField tracked cells={teamCells((half ? map?.half : map?.aligned) ?? [], measure)} tone={measure === "pickedUp" ? "pickedUp" : "scored"}
                smooth={ctx.settings.heatStyle === "smooth"} half={half}
                title={`${team} · Heatmap · ${MEASURES.find(([k]) => k === measure)![1]}${half ? " · Half field" : ""}`}
                label={`${team}: ${MEASURES.find(([k]) => k === measure)![1].toLowerCase()} per match${half ? ", the lower half folded onto the upper half" : ""}`} />
              <p className="caption">{half ? "The yellow alliance's side, the lower half folded onto the upper half." : "Every match turned to the yellow alliance's side."}</p>
            </>}
          </Card>

          <Card title="Auto paths" control={!!profile?.autoPaths.length && (
            <Switch label="Auto paths" value={ctx.settings.autoStyle} options={[["averaged", "Routines"], ["drawn", "As drawn"]]} onChange={(v) => ctx.changeSettings({ autoStyle: v })} />
          )}>
            {scouted(() => (!profile?.autoPaths.length && !profile?.starts.length ? <p>No auto paths drawn yet.</p>
              : ctx.settings.autoStyle === "averaged" && profile.autoPaths.length ? <>
                <AutoRoutines paths={profile.autoPaths} starts={profile.starts} title={`${team} · Auto paths`} />
                <p className="caption">Autos that drove the same route are one routine, most-used first: its runs averaged, then straightened. A shaded square is where it shot from, with the pieces per run.</p>
              </>
                : <AutoPaths paths={profile.autoPaths} starts={profile.starts} title={`${team} · Auto paths`} />))}
          </Card>

          <CyclesCard ctx={ctx} team={team} />

          <Card title="Matches">
            {matches.length ? (
              <div className="table-wrap">
                <table className="stable">
                  <thead>
                    <tr><th>Match</th><th>With</th><th>Against</th><th className="num">Win</th><th className="num">Result</th>
                      <th className="num" title="Scouted points in the match; in italics: the official share (the alliance's score less its scouted partner, or half) where nobody scouted">Pts</th></tr>
                  </thead>
                  <tbody>
                    {matches.map((f) => {
                      const side = sideOf(f, team)!;
                      const partner = (side === "red" ? f.red : f.blue).filter((t) => t !== team);
                      const opp = side === "red" ? f.blue : f.red;
                      const [mine, theirs] = side === "red" ? [f.redActual, f.blueActual] : [f.blueActual, f.redActual];
                      // Each side's teams in a block of its colour, as on the Schedule.
                      const block = (s: Side, ts: number[]) => ts.length > 0 && (
                        <span className={`ablock ${s}`}>{ts.map((t) => <TeamName key={t} team={t} onOpen={ctx.openTeam} />)}</span>
                      );
                      return (
                        <tr key={f.matchUuid} className="pick" onClick={() => ctx.openMatch(f.matchUuid)}>
                          <td>{labels.get(f.matchUuid)}</td>
                          <td>{block(side, partner)}</td>
                          <td>{block(side === "red" ? "blue" : "red", opp)}</td>
                          <td className="num">{pct(winChance(f, side))}</td>
                          <td className="num">{f.played && mine != null && theirs != null ? `${mine > theirs ? "Won" : mine < theirs ? "Lost" : "Tied"} ${mine}–${theirs}` : "–"}</td>
                          <td className="num"><PtsFig pts={scoutingFirst(scoutedMatchPoints(profile?.matchPoints, f), ctx.officialShare(f.matchUuid, team))} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : <p>No matches yet for this team.</p>}
          </Card>

        </div>
      </div>
    </div>
  );
}

// The team's robot, big, from its pit reports' photos. No card when there are none.
function RobotCard({ ctx, team, pitReportIds }: { ctx: Ctx; team: number; pitReportIds: string[] }) {
  const ids = usePitPhotoIds(ctx.api, pitReportIds);
  if (!ids.length) return null;
  return (
    <Card title="Robot">
      <RobotPhotoStrip api={ctx.api} ids={ids} team={team} />
    </Card>
  );
}
