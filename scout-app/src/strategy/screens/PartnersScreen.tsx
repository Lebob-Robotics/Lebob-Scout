import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Ctx } from "../StrategyApp";
import { Dropdown } from "../../shared/components/Dropdown";
import { Card, SortTable, TeamName, Tiles, type Col } from "../parts";
import { PARTNER_AUTOS, allianceBallPts, allianceBalls, buildModel, simInput, unlock, unlockWithKey, type EncFile, type PModel, type PModelTeam, type PartnersData, type Zone } from "../partners/model";
import { keepShut } from "../logic";
import { allianceCount, overlap, type Locked, type SimParams, type SimResult } from "../partners/sim";

// Who to partner with: our scouting at the event, played out many times (the rest of the qualifications, alliance
// selection and the playoffs) for every partner, under assumptions the drive team sets. Password-locked: the file is
// encrypted and the public page is public.
const DATA_URL = "/alliances/data.enc.json";
const KEY_STORE = "lsa:partners-key";
const SETTINGS_TITLE = "Assumptions";
const HOW_TITLE = "How the odds are worked out";
// These two start folded the first time; after that each remembers how it was left.
const FOLDED_ONCE = "lsa:partners-folded";

const f1 = (v: number | null | undefined) => (v == null || Number.isNaN(v) ? "–" : (Math.round(v * 10) / 10).toFixed(1));
const f0 = (v: number | null | undefined) => (v == null || Number.isNaN(v) ? "–" : String(Math.round(v)));
const pc = (v: number | null | undefined) => (v == null || Number.isNaN(v) ? "–" : `${Math.round(100 * v)}%`);
const topKey = (o: Record<string, number> | undefined) => Object.entries(o ?? {}).sort((a, b) => b[1] - a[1])[0]?.[0];

export function PartnersScreen({ ctx }: { ctx: Ctx }) {
  const [data, setData] = useState<PartnersData | null>(null);
  return data ? <Planner ctx={ctx} D={data} onLock={() => { sessionStorage.removeItem(KEY_STORE); setData(null); }} /> : <Gate onOpen={setData} />;
}

function Gate({ onOpen }: { onOpen(d: PartnersData): void }) {
  const [pw, setPw] = useState("");
  const [show, setShow] = useState(false);
  const [keep, setKeep] = useState(true);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const enc = useRef<Promise<EncFile> | null>(null);
  const file = () => (enc.current ??= fetch(DATA_URL, { cache: "no-cache" }).then((r) => {
    if (!r.ok) throw new Error(`Couldn't load the partner data (${r.status}).`);
    return r.json() as Promise<EncFile>;
  }).catch((e) => { enc.current = null; throw e; }));

  // A key kept from earlier in this tab opens it straight away, unless the file has been re-encrypted since.
  useEffect(() => {
    const kept = sessionStorage.getItem(KEY_STORE);
    if (!kept) return;
    let live = true;
    (async () => {
      try {
        const { salt, raw } = JSON.parse(kept) as { salt: string; raw: string };
        const e = await file();
        if (salt !== e.salt) throw new Error("stale");
        const d = await unlockWithKey(raw, e);
        if (live) onOpen(d);
      } catch { sessionStorage.removeItem(KEY_STORE); }
    })();
    return () => { live = false; };
  }, [onOpen]);

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    setBusy(true); setMsg({ text: "Unlocking…" });
    try {
      const e = await file();
      let out;
      try { out = await unlock(pw, e); } catch { throw new Error("Wrong password."); }
      if (keep) sessionStorage.setItem(KEY_STORE, JSON.stringify({ salt: e.salt, raw: out.rawKey }));
      setPw("");
      onOpen(out.data);
    } catch (err) {
      setMsg({ text: err instanceof Error ? err.message : String(err), bad: true });
    } finally { setBusy(false); }
  };

  return (
    <div className="strategy-screen">
      <Card title="Partners">
        <form className="partners-gate" onSubmit={submit}>
          <p>Team only. Enter the password to see who we should partner with, from our scouting.</p>
          <input type="text" name="username" value="lebob" autoComplete="username" hidden readOnly />
          <label className="label" htmlFor="partners-pw">Password</label>
          <div className="partners-pwrow">
            <input id="partners-pw" type={show ? "text" : "password"} autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} required />
            <button type="button" aria-pressed={show} onClick={() => setShow(!show)}>{show ? "Hide" : "Show"}</button>
          </div>
          <label className="partners-check"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Stay unlocked in this tab</label>
          <button type="submit" className="primary" disabled={busy}>Unlock</button>
          <p className={msg?.bad ? "save-note error" : "caption"} role="status" aria-live="polite">{msg?.text ?? ""}</p>
        </form>
      </Card>
    </div>
  );
}

type Row = { team: PModelTeam; pWin: number; pFin: number; pCan: number; finOpp?: string; shared: number };

// Real alliances as entered during selection, kept on this device per event.
const locksKey = (code: string) => `lsa:partners-locks:${code}`;
const readLocks = (code: string): Locked[] => {
  try { const v = JSON.parse(localStorage.getItem(locksKey(code)) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
};

function Planner({ ctx, D, onLock }: { ctx: Ctx; D: PartnersData; onLock(): void }) {
  useState(() => {
    try {
      if (!localStorage.getItem(FOLDED_ONCE)) { keepShut(SETTINGS_TITLE, true); keepShut(HOW_TITLE, true); localStorage.setItem(FOLDED_ONCE, "1"); }
    } catch { /* storage off: they show open */ }
  });
  const model = useMemo(() => buildModel(D), [D]);
  const us = model.T.get(D.us)!;
  const nAll = allianceCount(D.teams.length);
  const [usBalls, setUsBalls] = useState(() => +model.presets.best.toFixed(1));
  const [params, setParams] = useState<SimParams>({ noisy: true, N: 300, seed: 7 });
  const [locks, setLocksState] = useState<Locked[]>(() => readLocks(D.event.code));
  const setLocks = (next: Locked[]) => {
    const kept = next.filter((l) => l.captain != null);
    setLocksState(kept);
    try { localStorage.setItem(locksKey(D.event.code), JSON.stringify(kept)); } catch { /* this page load only */ }
  };
  // Each result is kept with the inputs it was run on, so a figure on screen is never mistaken for the new inputs'.
  const want = JSON.stringify([usBalls, params, locks]);
  const [result, setResult] = useState<{ key: string; sim?: SimResult; failed?: string } | null>(null);
  const sim = result?.sim ?? null;
  const running = result?.key !== want;
  const failed = running ? null : result?.failed ?? null;
  const [partner, setPartner] = useState<number | null>(null);
  const withRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const key = JSON.stringify([usBalls, params, locks]);
    const worker = new Worker(new URL("../partners/simWorker.ts", import.meta.url), { type: "module" });
    const timer = setTimeout(() => worker.postMessage(simInput(D, model, usBalls, params, locks)), 250);
    worker.onmessage = (e: MessageEvent<SimResult>) => setResult({ key, sim: e.data });
    worker.onerror = (e) => setResult((r) => ({ key, sim: r?.sim, failed: e.message || "The simulation failed." }));
    return () => { clearTimeout(timer); worker.terminate(); };
  }, [D, model, usBalls, params, locks]);

  const ours = locks.find((l) => l.captain === D.us || l.pick === D.us);
  const ourPartner = ours ? (ours.captain === D.us ? ours.pick : ours.captain) : null;
  const choosing = ours?.captain === D.us && ours.pick == null;
  const title = ourPartner != null ? "Our alliance" : choosing ? `Our pick (seed ${ours!.seed})` : "Who to partner with";
  // Captains entered but still choosing: we only join them if they pick us.
  const openCaptains = new Set(locks.filter((l) => l.pick == null && l.captain !== D.us).map((l) => l.captain!));
  // While a seed before ours is still to be entered, its captain may take a team first, so "Can pair" still matters.
  const earlierOpen = choosing && Array.from({ length: ours!.seed - 1 }, (_, i) => i + 1).some((s) => !locks.some((l) => l.seed === s && l.pick != null));
  const allFull = locks.filter((l) => l.pick != null).length >= nAll && !ours;
  const takenTeams = new Set(locks.flatMap((l) => [l.captain, l.pick]).filter((t): t is number => t != null && t !== D.us && t !== ourPartner));

  const rows: Row[] = sim ? Object.entries(sim.partners).flatMap(([p, s]) => {
    const team = model.T.get(+p);
    if (!team || !s.possible || s.possible < sim.N * 0.03) return [];
    return [{ team, pWin: s.win / s.possible, pFin: s.fin / s.possible, pCan: s.possible / sim.N, finOpp: topKey(s.finOpp), shared: overlap(us.space, team.space) }];
  }) : [];
  rows.sort((a, b) => b.pWin - a.pWin);
  const best = rows[0];
  const shown = partner ?? ourPartner ?? best?.team.team ?? null;
  const seeds = sim?.ourSeeds ?? {};
  const share = (k: number) => (sim ? Object.entries(seeds).reduce((a, [s, c]) => a + (+s <= k ? c : 0), 0) / sim.N : null);
  const median = (() => { if (!sim) return null; let acc = 0; for (const s of Object.keys(seeds).map(Number).sort((a, b) => a - b)) { acc += seeds[s]; if (acc >= sim.N / 2) return s; } return null; })();
  const name = (n: number) => model.T.get(n)?.name;
  const team = (n: number) => <TeamName team={n} name={name(n)} onOpen={ctx.openTeam} />;
  const pair = (key?: string) => (key ? <span className="partners-pair">{key.split("+").map((n) => <span key={n}>{team(+n)}</span>)}</span> : "–");
  const pick = (n: number) => { setPartner(n); withRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }); };

  const cols: Col<Row>[] = [
    { key: "team", label: "Team", value: (r) => r.team.team, natural: "asc", show: (r) => <>{team(r.team.team)}{PARTNER_AUTOS[r.team.team] && <span className="tag">our auto</span>}{openCaptains.has(r.team.team) && <span className="tag" title="An entered captain still choosing: only if they pick us">captain: only if they pick us</span>}</> },
    { key: "win", label: "We win the event", num: true, value: (r) => r.pWin, show: (r) => <Meter v={r.pWin} />, title: "Our chance to win the event with this team as our partner" },
    { key: "fin", label: "Reach final", num: true, value: (r) => r.pFin, show: (r) => pc(r.pFin), title: "Our chance to reach the final with this team" },
    ...((choosing && !earlierOpen) || ourPartner != null ? [] : [{ key: "can", label: choosing ? "Still free" : "Can team up", num: true, value: (r: Row) => r.pCan, show: (r: Row) => pc(r.pCan), title: choosing ? "How often they are still free when it's our turn: a captain before us may take them first" : "How often both teams are still free when one of us picks. It does not mean they would pick us" }]),
    { key: "pts", label: "Points they add", num: true, value: (r) => r.team.pts, show: (r) => <>{f0(r.team.pts)}{r.team.n < 2 && <small className="place"> {r.team.n} scouted</small>}</>, title: "Points a match: scouted balls times points per ball, plus parking" },
    { key: "shared", label: "Shares our space", num: true, natural: "asc", value: (r) => r.shared, show: (r) => pc(r.shared), title: "How much of the field they use is also where we shoot and collect. Partners sharing squares have not scored less in our scouting, so this doesn't change the odds" },
    { key: "zone", label: "Shoots from", value: (r) => r.team.zone.dead, natural: "asc", show: (r) => <Zones z={r.team.zone} />, title: "Dead-on (red), angled (amber), wide (green), mid-field (grey). Dead-on shooters are easy to defend" },
  ];

  const winRows = sim ? Object.entries(sim.finalists).map(([key, fin]) => ({ key, win: (sim.winners[key] ?? 0) / sim.N, fin: fin / sim.N }))
    .sort((a, b) => b.win - a.win).slice(0, nAll) : [];
  const winCols: Col<(typeof winRows)[number]>[] = [
    { key: "al", label: "Alliance", value: (w) => w.key, show: (w) => <>{pair(w.key)}{w.key.split("+").map(Number).includes(D.us) && <span className="tag">us</span>}</> },
    { key: "win", label: "Wins", num: true, value: (w) => w.win, show: (w) => <Meter v={w.win} /> },
    { key: "fin", label: "Final", num: true, value: (w) => w.fin, show: (w) => pc(w.fin) },
  ];

  const set = (patch: Partial<SimParams>) => setParams((p) => ({ ...p, ...patch }));
  const [settingsKey, setSettingsKey] = useState(0);
  const settingsRef = useRef<HTMLDivElement>(null);
  const openSettings = () => { setSettingsKey((k) => k + 1); requestAnimationFrame(() => settingsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })); };
  const [showAll, setShowAll] = useState(false);
  const TOP = 10;
  const chips = (list: Row[]) => (list.length > 0 && (
    <div className="partners-chips">
      {list.map((r) => <button key={r.team.team} type="button" onClick={() => pick(r.team.team)}><span>{r.team.name}</span><b>{pc(r.pWin)}</b></button>)}
    </div>
  ));
  const ourStats = ourPartner != null ? sim?.partners[ourPartner] : undefined;

  let answer: ReactNode = <p className="partners-big">Working it out…</p>;
  if (sim && ourPartner != null) {
    answer = <>
      <p className="partners-kicker">Lebob with</p>
      <p className="partners-big">{name(ourPartner)} <small>{ourPartner}</small></p>
      {ourStats?.possible ? <>
        <p className="partners-sub">We win the event <b>{pc(ourStats.win / ourStats.possible)}</b> of the time and reach the final <b>{pc(ourStats.fin / ourStats.possible)}</b>.</p>
        {topKey(ourStats.finOpp) && <p className="partners-line">Likeliest final opponent: {pair(topKey(ourStats.finOpp))}</p>}
      </> : <p className="partners-sub">No playoff results for this alliance in the simulation.</p>}
    </>;
  } else if (sim && choosing) {
    answer = best ? <>
      <p className="partners-kicker">Our turn to pick</p>
      <p className="partners-big">{best.team.name} <small>{best.team.team}</small></p>
      <p className="partners-sub">With them we win the event <b>{pc(best.pWin)}</b> of the time{earlierOpen ? ", if no captain before us takes them first" : ""}.</p>
      {rows.length > 1 && <><p className="partners-line">If they say no:</p>{chips(rows.slice(1, 4))}</>}
    </> : <p className="partners-big">No free team left to pick.</p>;
  } else if (sim && allFull) {
    answer = <><p className="partners-big">Every alliance is full</p><p className="partners-sub">We are not in any of them. Who is likely to win is below.</p></>;
  } else if (sim) {
    const cap = share(nAll);
    answer = best ? <>
      <p className="partners-kicker">Best partner</p>
      <p className="partners-big">{best.team.name} <small>{best.team.team}</small></p>
      <p className="partners-sub">If we end up together, we win the event <b>{pc(best.pWin)}</b> of the time.</p>
      {rows.length > 1 && <><p className="partners-line">Next best:</p>{chips(rows.slice(1, 4))}</>}
      {!locks.length && cap != null && <p className="partners-line">We're most likely seed <b>{median ?? "–"}</b>. We're a captain in {pc(cap)} of simulated events{cap < 0.5 ? ", so usually a captain has to pick us." : "."}</p>}
    </> : <p className="partners-big">No partner left for us in these simulations.</p>;
  }

  return (
    <div className="strategy-screen partners">
      <Card title={title} className="partners-answer" control={<button type="button" onClick={onLock}>Lock</button>}>
        <div className={running && sim ? "partners-ans stale" : "partners-ans"}>{answer}</div>
        <p className="caption keep partners-status" role="status">
          {running ? "Updating…" : failed ? failed : sim ? `${sim.N} simulated events from our scouting (${D.observations} reports). We score ${f1(usBalls)} balls a match. ` : ""}
          {!running && sim && <button type="button" className="partners-link" onClick={openSettings}>Change</button>}
        </p>
      </Card>

      <Selection model={model} us={D.us} nAll={nAll} locks={locks} onLocks={setLocks} ourPicks={choosing ? rows : []} />

      {sim && rows.length > 0 && (
        <Card title={choosing ? "Every free team, ranked" : ourPartner != null ? "Our partner" : "Every partner, ranked"}>
          <SortTable label="Partners" rows={showAll ? rows : rows.slice(0, TOP)} cols={cols} initial={{ key: "win", dir: "desc" }} rowKey={(r) => r.team.team} onRow={(r) => pick(r.team.team)} />
          {rows.length > TOP && <button type="button" className="partners-more" onClick={() => setShowAll(!showAll)}>{showAll ? `Show the top ${TOP}` : `Show all ${rows.length}`}</button>}
          <p className="caption keep partners-legend"><span><i className="zd" /> dead-on</span><span><i className="za" /> angled</span><span><i className="zw" /> wide</span><span><i className="zm" /> mid-field</span> Tap a row for that team's details.</p>
        </Card>
      )}

      <div ref={withRef}>
        {sim && shown != null && <WithPartner ctx={ctx} model={model} sim={sim} partner={shown} onPartner={setPartner} ourBalls={usBalls} pair={pair} taken={takenTeams.has(shown)} />}
      </div>

      {sim && winRows.length > 0 && (
        <Card title="Who wins the event">
          <SortTable label="Event winner" rows={winRows} cols={winCols} initial={{ key: "win", dir: "desc" }} rowKey={(w) => w.key} />
          <p className="caption keep">{locks.length ? "With the alliances entered kept; the rest as captains likely pick." : "Before selection, with us left out unless we are a captain."}</p>
        </Card>
      )}

      <div ref={settingsRef}>
        <Card title={SETTINGS_TITLE} openKey={settingsKey}>
          <div className="partners-controls">
            <Slider id="p-balls" label="Balls we score a match" value={usBalls} min={5} max={50} step={0.5} show={f1(usBalls)} onChange={setUsBalls}
              presets={[["Best healthy match", model.presets.best], ["Healthy average", model.presets.healthyAvg], ["All scouted", model.presets.scouted]]}
              hint={`Field average ${f1(model.fieldMean)}. A ball is worth about ${f1(model.k)} points.`} />
            <div className="partners-ctl">
              <span className="label">How other captains pick</span>
              <div className="seg" role="group" aria-label="How other captains pick">
                <button type="button" aria-pressed={params.noisy} onClick={() => set({ noisy: true })}>Usually the best</button>
                <button type="button" aria-pressed={!params.noisy} onClick={() => set({ noisy: false })}>Always the best</button>
              </div>
              <span className="label">Simulated events</span>
              <div className="seg" role="group" aria-label="Simulated events">
                {[150, 300, 1000].map((n) => <button key={n} type="button" aria-pressed={params.N === n} onClick={() => set({ N: n })}>{n}</button>)}
              </div>
            </div>
          </div>
        </Card>
      </div>

      <Card title={HOW_TITLE}>
        <ul className="partners-how">
          <li>Strength is the balls our scouts saw each robot score per match, not OPR. A team with few scouted matches is pulled towards the field average ({f1(model.fieldMean)} balls).</li>
          <li>Over {D.calibration.alliances} alliances with both robots scouted, scouted balls track the official Hive points with a correlation of {D.calibration.corr.toFixed(2)}. A ball is worth {f1(D.calibration.pointsPerBall)} points; about {f1(1 / D.calibration.tipsPerBall)} balls earn a tip.</li>
          <li>Two robots don't simply add up: they share one supply of balls. {Number.isFinite(model.fit.ceil)
            ? <>Fitted to {model.fit.alliances} real alliance scores, an alliance's points level off: {f0(allianceBallPts(model.fit, 40))} for 40 balls, {f0(allianceBallPts(model.fit, 60))} for 60, {f0(allianceBallPts(model.fit, 90))} for 90, plus parking. The most balls scouted for one alliance so far is {f0(model.fit.maxBalls)}, so beyond that it is a guess.</>
            : <>Too few alliances with both robots scouted to see where scores level off, so points rise in a straight line.</>}</li>
          <li>Predicting each played match from the teams' other matches, the real margin missed by about {f0(model.fit.marginSd)} points{model.fit.games ? ` (${model.fit.games} matches)` : ""}. That miss sets how often the weaker alliance wins: fouls, autos, bad matches and how little we have seen of each team all go into it.</li>
          <li>Our own figure is set under {SETTINGS_TITLE}. Our scouted average ({f1(us.ballsRaw)}) includes the match we broke down.</li>
          {D.season ? <>
            <li>Defence and getting in the way, measured on the official scores of {D.season.alliances} alliances at {D.season.events} events this season: each team's effect on its opponents' score, pulled towards 0 because one match says little. The biggest here takes {f1(Math.max(...[...model.T.values()].map((x) => x.def)))} points off its opponents; {us.def >= 0 ? <>we take {f1(us.def)}</> : <>ours score {f1(-us.def)} more than usual</>}. Our scouts saw robots facing us score {us.suppression ? f1(-us.suppression.mean) : "–"} fewer teleop balls ({us.suppression?.n ?? 0} matches), but the official scores don't show it.</li>
            <li>Autos clash: two robots' autos go for the same balls. An alliance's official auto was {pc(D.season.autoClash)} of the weaker robot's auto short of the two added together, so a partner with a strong auto adds less than its auto suggests.</li>
            <li>Playoff defence: playoff alliances this season scored about 3 points under what their qualification matches predicted, the same for dead-on and angled shooters, so it doesn't change who wins.</li>
          </> : <li>No season scores for this event yet, so defence and clashing autos are left out.</li>}
          <li>Space: where a robot shoots and collects, from the scouts' squares. Partners sharing squares scored no less together in our scouting, so it doesn't change the odds.</li>
          <li>Each simulated event plays the remaining qualifications (win, SWARM and POLLINATOR ranking points), ranks the teams, lets captains pick, then plays the double-elimination playoffs with a best-of-3 final. Alliances entered under Alliance selection are kept as they are.</li>
          <li>Not modelled: friendships between teams, robots breaking in the playoffs, and declined picks.</li>
        </ul>
        <p className="caption keep">Data built {D.builtAt.slice(0, 16).replace("T", " ")} UTC.</p>
      </Card>
    </div>
  );
}

// Enter the real alliances as selection happens: the next slot is asked for with the likeliest teams as buttons, and
// every seed stays editable on the board below.
function Selection({ model, us, nAll, locks, onLocks, ourPicks }: {
  model: PModel; us: number; nAll: number; locks: Locked[]; onLocks(l: Locked[]): void; ourPicks: Row[];
}) {
  const at = (seed: number) => locks.find((l) => l.seed === seed);
  const used = (except: number | null) => new Set(locks.flatMap((l) => [l.captain, l.pick]).filter((t): t is number => t != null && t !== except));
  const taken = used(null);
  const byRank = [...model.T.values()].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || a.team - b.team);
  const byBalls = [...model.T.values()].sort((a, b) => b.balls - a.balls);
  const nm = (n: number) => model.T.get(n)?.name ?? String(n);
  const label = (t: PModelTeam) => `${t.team} ${t.name}${t.rank ? ` · rank ${t.rank}` : ""}${t.team === us ? " (us)" : ""}`;
  const items = (list: PModelTeam[], current: number | null) => [{ value: "none", label: "Clear" },
    ...list.filter((t) => !used(current).has(t.team)).map((t) => ({ value: String(t.team), label: label(t) }))];
  const change = (seed: number, patch: Partial<Locked>) => {
    const cur = at(seed) ?? { seed, captain: null, pick: null };
    const next = { ...cur, ...patch };
    if (next.captain == null) next.pick = null;
    onLocks([...locks.filter((l) => l.seed !== seed), next].sort((a, b) => a.seed - b.seed));
  };
  const val = (v: string) => (v === "none" ? null : +v);

  let next: { seed: number; role: "captain" | "pick" } | null = null;
  for (let s = 1; s <= nAll && !next; s++) {
    const l = at(s);
    if (l?.captain == null) next = { seed: s, role: "captain" };
    else if (l.pick == null) next = { seed: s, role: "pick" };
  }
  const nextCap = next?.role === "pick" ? at(next.seed)!.captain! : null;
  let quick: { team: number; note: string }[] = [];
  if (next?.role === "captain") quick = byRank.filter((t) => !taken.has(t.team)).slice(0, 3).map((t) => ({ team: t.team, note: t.rank ? `rank ${t.rank}` : "unranked" }));
  else if (nextCap === us) quick = ourPicks.filter((r) => !taken.has(r.team.team)).slice(0, 4).map((r) => ({ team: r.team.team, note: `we win ${pc(r.pWin)}` }));
  else if (nextCap != null) {
    quick = byBalls.filter((t) => !taken.has(t.team) && t.team !== nextCap && t.team !== us).slice(0, 4).map((t) => ({ team: t.team, note: `${f1(t.ballsRaw)} balls` }));
    if (!taken.has(us)) quick.push({ team: us, note: "us" });
  }
  const choose = (t: number) => next && change(next.seed, next.role === "captain" ? { captain: t } : { pick: t });
  const last = [...locks].sort((a, b) => b.seed - a.seed)[0];
  const undo = () => last && change(last.seed, last.pick != null ? { pick: null } : { captain: null });
  const clearAll = () => { if (confirm("Clear every alliance entered?")) onLocks([]); };

  return (
    <Card title="Alliance selection" control={locks.length ? <div className="partners-selctl"><button type="button" onClick={undo}>Undo</button><button type="button" onClick={clearAll}>Clear all</button></div> : undefined}>
      {next ? (
        <div className="partners-next">
          <p className="partners-step">
            {next.role === "captain" ? <>Now: who is the <b>seed {next.seed} captain</b>?</> : <>Now: who does <b>{nm(nextCap!)}</b> (seed {next.seed}) pick?</>}
          </p>
          <div className="partners-quick">
            {quick.map((q) => (
              <button key={q.team} type="button" className={q.team === us ? "us" : undefined} onClick={() => choose(q.team)}>
                <b>{nm(q.team)}</b><small>{q.team} · {q.note}</small>
              </button>
            ))}
            <Dropdown label={`Seed ${next.seed} ${next.role}: another team`} value="" placeholder="Another team…"
              items={items(next.role === "captain" ? byRank : byBalls, null).filter((i) => i.value !== "none" && +i.value !== nextCap)}
              onChange={(v) => choose(+v)} />
          </div>
          {!locks.length && <p className="caption keep">Tap teams as they're announced. The odds above update after each one.</p>}
        </div>
      ) : <p className="partners-step">All {nAll} alliances are in.</p>}
      <div className="partners-sel">
        {Array.from({ length: nAll }, (_, i) => i + 1).map((seed) => {
          const l = at(seed);
          const mine = l?.captain === us || l?.pick === us;
          const isNext = next?.seed === seed;
          return (
            <div key={seed} className={["partners-seed", mine && "ours", isNext && "next"].filter(Boolean).join(" ")}>
              <span className="partners-seedno">{seed}</span>
              <Dropdown label={`Seed ${seed} captain`} value={l?.captain != null ? String(l.captain) : ""} placeholder="Captain"
                items={items(byRank, l?.captain ?? null)} onChange={(v) => change(seed, { captain: val(v) })} />
              {l?.captain != null
                ? <Dropdown label={`Seed ${seed} pick`} value={l.pick != null ? String(l.pick) : ""} placeholder="Pick"
                    items={items(byBalls, l.pick)} onChange={(v) => change(seed, { pick: val(v) })} />
                : <span className="caption">Pick</span>}
            </div>
          );
        })}
      </div>
    </Card>
  );
}function WithPartner({ ctx, model, sim, partner, onPartner, ourBalls, pair, taken }: {
  ctx: Ctx; model: PModel; sim: SimResult; partner: number; onPartner(n: number): void; ourBalls: number; pair(key?: string): ReactNode; taken: boolean;
}) {
  const t = model.T.get(partner);
  const us = model.T.get(model.us)!;
  const s = sim.partners[partner];
  const items = [...model.T.values()].filter((x) => x.team !== model.us).sort((a, b) => b.balls - a.balls)
    .map((x) => ({ value: String(x.team), label: `${x.team} ${x.name} · ${f1(x.ballsRaw)} balls` }));
  type O = { key: string; met: number; won: number; pts: number; z: Record<Zone, number> };
  const opps: O[] = s && s.possible ? Object.entries(s.opp).map(([key, o]) => {
    const ts = key.split("+").map((n) => model.T.get(+n)!).filter(Boolean);
    const mean = (f: (x: PModelTeam) => number) => ts.reduce((a, x) => a + f(x), 0) / (ts.length || 1);
    return { key, met: o.met / s.possible, won: o.met ? o.won / o.met : 0, pts: ts.reduce((a, x) => a + x.pts, 0),
      z: { dead: mean((x) => x.zone.dead), angled: mean((x) => x.zone.angled), wide: mean((x) => x.zone.wide), mid: mean((x) => x.zone.mid) } };
  }).sort((a, b) => b.met - a.met).slice(0, 12) : [];
  const cols: Col<O>[] = [
    { key: "opp", label: "Opponent alliance", value: (o) => o.key, show: (o) => pair(o.key) },
    { key: "met", label: "Per event", num: true, value: (o) => o.met, show: (o) => f1(o.met), title: "How many times a simulated event has us play them" },
    { key: "won", label: "We win", num: true, value: (o) => o.won, show: (o) => <Meter v={o.won} />, title: "How often we beat them when we play them" },
    { key: "pts", label: "Their pts", num: true, value: (o) => o.pts, show: (o) => f0(o.pts) },
    { key: "zone", label: "Where they shoot", value: (o) => o.z.dead, natural: "asc", show: (o) => <Zones z={o.z} /> },
  ];
  const ourAuto = us.balls > 0 ? (us.autoBalls * ourBalls) / us.balls : us.autoBalls;
  const overlap = t && us.matches.some((m) => m.start && t.matches.some((x) => x.start === m.start));
  return (
    <Card title="Team details" keepControl control={<Dropdown label="Partner" value={String(partner)} onChange={(v) => onPartner(+v)} items={items} />}>
      {!t ? <p>Unknown team.</p> : taken ? <p>{t.name} is already in an alliance entered under Alliance selection.</p> : !s || !s.possible ? <p>In these simulations {t.name} and we never end up on one alliance: both are picked before either of us can pick.</p> : (
        <>
          <Tiles tiles={[
            ["win the event", pc(s.win / s.possible)],
            ["reach the final", pc(s.fin / s.possible)],
            ["alliance points", `${f0(allianceBallPts(model.fit, allianceBalls([ourBalls, t.balls], [ourAuto, t.autoBalls], model.clash)) + us.swarm + t.swarm)}`],
            ["usual seed", topKey(s.seeds) ?? "–"],
          ]} />
          <div className="cols">
            <div className="col">
              <h3 className="partners-h3"><TeamName team={t.team} name={t.name} onOpen={ctx.openTeam} /></h3>
              <ul className="partners-how">
                <li>{f1(t.ballsRaw)} balls a match ({f1(t.auto)} auto, {f1(t.tele)} teleop) over {t.n} scouted match{t.n === 1 ? "" : "es"}, best {f0(t.best)}.</li>
                <li>Shoots dead-on {pc(t.zone.dead)}, angled {pc(t.zone.angled)}, wide {pc(t.zone.wide)}.</li>
                {t.season && <li>{t.def >= 0 ? <>Takes {f1(t.def)} points a match off its opponents</> : <>Its opponents score {f1(-t.def)} points a match more than usual</>} ({t.season.n} official matches this season).</li>}
                <li>Parks {pc(t.park)} of matches. {t.broke ? `Broke down in ${t.broke}.` : "No breakdowns scouted."}</li>
              </ul>
            </div>
            <div className="col">
              <h3 className="partners-h3">Autos together</h3>
              <ul className="partners-how">
                <li>{PARTNER_AUTOS[t.team] ? <>We have an auto written for them: <b>{PARTNER_AUTOS[t.team]}</b>.</> : "We have no auto written for them: run a solo auto and agree start sides."}</li>
                <li>{f1(t.autoBalls)} auto balls to our {f1(ourAuto)}: together about {f1(t.autoBalls + ourAuto - model.clash * Math.min(t.autoBalls, ourAuto))}, as two autos go for the same balls.</li>
                <li>Their start squares: {t.matches.map((m) => m.start).filter(Boolean).join(", ") || "not scouted"}. Ours: {us.matches.map((m) => m.start).filter(Boolean).join(", ") || "not scouted"}.</li>
                {overlap && <li><b>Start squares overlap:</b> agree who takes which side before the match.</li>}
              </ul>
            </div>
          </div>
          {opps.length > 0 && <SortTable label="Opponents" rows={opps} cols={cols} initial={{ key: "met", dir: "desc" }} rowKey={(o) => o.key} />}
          <p className="caption keep">The 12 playoff alliances we meet most often with this partner.</p>
        </>
      )}
    </Card>
  );
}

function Slider({ id, label, value, min, max, step, show, onChange, presets = [], hint }: {
  id: string; label: string; value: number; min: number; max: number; step: number; show: string; onChange(v: number): void; presets?: [string, number][]; hint?: string;
}) {
  return (
    <div className="partners-ctl">
      <label className="label partners-lab" htmlFor={id}><span>{label}</span><output htmlFor={id}>{show}</output></label>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} />
      {presets.length > 0 && (
        <div className="partners-presets">
          {presets.map(([l, v]) => <button key={l} type="button" aria-pressed={Math.abs(value - v) < step / 2} onClick={() => onChange(+v.toFixed(1))}>{l} ({f1(v)})</button>)}
        </div>
      )}
      {hint && <p className="caption keep">{hint}</p>}
    </div>
  );
}

const Meter = ({ v }: { v: number }) => (
  <span className="partners-meter">{pc(v)}<span aria-hidden="true"><i style={{ width: `${Math.min(100, 100 * v)}%` }} /></span></span>
);

const Zones = ({ z }: { z: Record<Zone, number> }) => (
  <span className="partners-zones" title={`dead-on ${pc(z.dead)}, angled ${pc(z.angled)}, wide ${pc(z.wide)}, mid-field ${pc(z.mid)}`}>
    <i className="zd" style={{ width: `${100 * z.dead}%` }} /><i className="za" style={{ width: `${100 * z.angled}%` }} />
    <i className="zw" style={{ width: `${100 * z.wide}%` }} /><i className="zm" style={{ width: `${100 * z.mid}%` }} />
  </span>
);
