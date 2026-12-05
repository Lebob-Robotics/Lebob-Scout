import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Ctx } from "../StrategyApp";
import { Dropdown } from "../../shared/components/Dropdown";
import { Card, SortTable, TeamName, Tiles, type Col } from "../parts";
import { PARTNER_AUTOS, buildModel, simInput, unlock, unlockWithKey, type EncFile, type PModel, type PModelTeam, type PartnersData, type Zone } from "../partners/model";
import { allianceCount, overlap, type Locked, type SimParams, type SimResult } from "../partners/sim";

// Who to partner with: our scouting at the event, played out many times (the rest of the qualifications, alliance
// selection and the playoffs) for every partner, under assumptions the drive team sets. Password-locked: the file is
// encrypted and the public page is public.
const DATA_URL = "/alliances/data.enc.json";
const KEY_STORE = "lsa:partners-key";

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
  const model = useMemo(() => buildModel(D), [D]);
  const us = model.T.get(D.us)!;
  const nAll = allianceCount(D.teams.length);
  const measured = us.suppression ? Math.max(0, -us.suppression.mean) : 0;
  const [usBalls, setUsBalls] = useState(() => +model.presets.best.toFixed(1));
  const [params, setParams] = useState<SimParams>({ cong: +measured.toFixed(1), dfn: 0, noisy: true, space: 0, N: 300, seed: 7 });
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
  const title = ourPartner != null ? "Our alliance" : choosing ? `Who we should pick (seed ${ours!.seed})` : "Who to partner with";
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
    { key: "team", label: choosing ? "Pick" : "Partner", value: (r) => r.team.team, natural: "asc", show: (r) => <>{team(r.team.team)}{PARTNER_AUTOS[r.team.team] && <span className="tag">our auto</span>}{openCaptains.has(r.team.team) && <span className="tag" title="An entered captain still choosing: only if they pick us">captain, if they pick us</span>}</> },
    { key: "win", label: choosing ? "We win" : "Win if paired", num: true, value: (r) => r.pWin, show: (r) => <Meter v={r.pWin} />, title: "Our chance to win the event when this alliance forms" },
    { key: "fin", label: "Final", num: true, value: (r) => r.pFin, show: (r) => pc(r.pFin), title: "Our chance to reach the final when this alliance forms" },
    ...((choosing && !earlierOpen) || ourPartner != null ? [] : [{ key: "can", label: "Can pair", num: true, value: (r: Row) => r.pCan, show: (r: Row) => pc(r.pCan), title: choosing ? "How often they are still free when we pick: a captain before us may take them first" : "How often both teams are still free when one of us picks. It does not mean they would pick us" }]),
    { key: "pts", label: "Their pts", num: true, value: (r) => r.team.pts, show: (r) => <>{f0(r.team.pts)}{r.team.n < 2 && <small className="place"> {r.team.n} scouted</small>}</>, title: "Points a match they add: scouted balls times points per ball, plus parking" },
    { key: "shared", label: "Space shared", num: true, natural: "asc", value: (r) => r.shared, show: (r) => pc(r.shared), title: "How much of the field they use is also where we shoot and collect (0% none, 100% the same squares). Lower leaves us room" },
    { key: "zone", label: "Where they shoot", value: (r) => r.team.zone.dead, natural: "asc", show: (r) => <Zones z={r.team.zone} />, title: "Share of balls scored dead-on (red), angled (amber), wide (green) and from mid-field (grey). Dead-on shooters are easy to defend" },
    { key: "opp", label: "Likeliest final opponent", value: (r) => r.finOpp ?? "", show: (r) => pair(r.finOpp) },
  ];

  const winRows = sim ? Object.entries(sim.finalists).map(([key, fin]) => ({ key, win: (sim.winners[key] ?? 0) / sim.N, fin: fin / sim.N }))
    .sort((a, b) => b.win - a.win).slice(0, nAll) : [];
  const winCols: Col<(typeof winRows)[number]>[] = [
    { key: "al", label: "Alliance", value: (w) => w.key, show: (w) => <>{pair(w.key)}{w.key.split("+").map(Number).includes(D.us) && <span className="tag">us</span>}</> },
    { key: "win", label: "Wins", num: true, value: (w) => w.win, show: (w) => <Meter v={w.win} /> },
    { key: "fin", label: "Final", num: true, value: (w) => w.fin, show: (w) => pc(w.fin) },
  ];

  const set = (patch: Partial<SimParams>) => setParams((p) => ({ ...p, ...patch }));
  return (
    <div className="strategy-screen partners">
      <Card title="Your assumptions" control={<button type="button" onClick={onLock}>Lock</button>}>
        <div className="partners-controls">
          <Slider id="p-balls" label="Our balls scored per match" value={usBalls} min={5} max={50} step={0.5} show={f1(usBalls)} onChange={setUsBalls}
            presets={[["Best healthy match", model.presets.best], ["Healthy average", model.presets.healthyAvg], ["All scouted", model.presets.scouted]]}
            hint={`Field average ${f1(model.fieldMean)}. A ball is worth about ${f1(model.k)} points.`} />
          <Slider id="p-cong" label="Balls each opponent loses to our congestion" value={params.cong} min={0} max={10} step={0.1} show={f1(params.cong)} onChange={(v) => set({ cong: v })}
            presets={[["None", 0], ...(us.suppression ? [[`Scouted, ${us.suppression.n} samples`, measured]] as [string, number][] : [])]}
            hint="Fewer balls for each robot facing us, in every match." />
          <Slider id="p-dfn" label="Playoff defence on dead-on shooters" value={params.dfn} min={0} max={0.6} step={0.05} show={pc(params.dfn)} onChange={(v) => set({ dfn: v })}
            hint="Share of a robot's dead-on balls lost to defence in the playoffs. Robots that shoot from angles lose less." />
          <Slider id="p-space" label="Partners in each other's way" value={params.space} min={0} max={0.5} step={0.05} show={pc(params.space)} onChange={(v) => set({ space: v })}
            hint="Share of both partners' balls lost if they use exactly the same squares; less as they share less. Our scouting so far shows no clear loss (36 alliances), so it starts at 0." />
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
        <p className="caption keep" role="status">{running ? "Simulating…" : failed ? failed : sim ? `${sim.N} events simulated in ${sim.ms} ms.` : ""}</p>
      </Card>

      <Selection model={model} us={D.us} nAll={nAll} locks={locks} onLocks={setLocks} />

      {sim && (
        <Card title={title}>
          {ourPartner == null && (
            <Tiles tiles={[
              [choosing ? "best pick" : "best partner", best ? name(best.team.team) : "–"],
              ["we win with them", best ? pc(best.pWin) : "–"],
              ...(choosing ? [] : [["our seed, median", median ?? "–"], [`we captain (top ${sim.nAll})`, pc(share(sim.nAll))]] as [string, ReactNode][]),
            ]} />
          )}
          {rows.length ? <SortTable label="Partners" rows={rows} cols={cols} initial={{ key: "win", dir: "desc" }} rowKey={(r) => r.team.team} onRow={(r) => pick(r.team.team)} />
            : <p>{allFull ? "Every seed has its captain and pick, and we are not in an alliance." : "No partner left for us in these simulations."}</p>}
          <p className="caption keep">{choosing
            ? `Every team still free, with the alliances entered above fixed and the rest picked as the captains likely will. Pick for the win chance; Their pts and Space shared show why.${earlierOpen ? " A seed before ours isn't entered yet, so Can pair shows how often a team is still there when we pick." : ""}`
            : `From our scouting at ${D.event.name} (${D.observations} reports). Tap a row for that partner's matchups; tap a team to open it.`}</p>
        </Card>
      )}

      <div ref={withRef}>
        {sim && shown != null && <WithPartner ctx={ctx} model={model} sim={sim} partner={shown} onPartner={setPartner} ourPts={usBalls * model.k + us.swarm} pair={pair} taken={takenTeams.has(shown)} />}
      </div>

      {sim && winRows.length > 0 && (
        <Card title="Event winner">
          <SortTable label="Event winner" rows={winRows} cols={winCols} initial={{ key: "win", dir: "desc" }} rowKey={(w) => w.key} />
          <p className="caption keep">{locks.length ? "With the alliances entered fixed; the rest as captains likely pick, leaving us out unless we are entered." : "Before selection, leaving us out unless we are a captain."}</p>
        </Card>
      )}

      <Card title="How it works">
        <ul className="partners-how">
          <li>Strength is the balls our scouts saw each robot score per match, not OPR. A team with few scouted matches is pulled towards the field average ({f1(model.fieldMean)} balls).</li>
          <li>Over {D.calibration.alliances} alliances with both robots scouted, scouted balls track the official Hive points with a correlation of {D.calibration.corr.toFixed(2)}. A ball is worth {f1(D.calibration.pointsPerBall)} points; about {f1(1 / D.calibration.tipsPerBall)} balls earn a tip.</li>
          <li>A robot varies by about {f1(D.spread.within)} balls from match to match, and each simulated match draws from that.</li>
          <li>Our own figure is the first slider. Our scouted average ({f1(us.ballsRaw)}) includes the match we broke down.</li>
          <li>Congestion: robots facing us scored {us.suppression ? f1(-us.suppression.mean) : "–"} fewer teleop balls than in their other matches ({us.suppression?.n ?? 0} samples, a small sample).</li>
          <li>Space: where a robot shoots and collects, from the scouts' squares. Partners sharing squares scored no less together in our scouting so far, so the slider is a judgement call.</li>
          <li>Each simulated event plays the remaining qualifications (win, SWARM and POLLINATOR ranking points), ranks the teams, lets captains pick, then plays the double-elimination playoffs with a best-of-3 final. Alliances entered under Alliance selection are kept as they are.</li>
          <li>Not modelled: friendships between teams, robots breaking in the playoffs, and declined picks.</li>
        </ul>
        <p className="caption keep">Data built {D.builtAt.slice(0, 16).replace("T", " ")} UTC.</p>
      </Card>
    </div>
  );
}

// Enter the real alliances as selection happens: each seed's captain, then its pick.
function Selection({ model, us, nAll, locks, onLocks }: { model: PModel; us: number; nAll: number; locks: Locked[]; onLocks(l: Locked[]): void }) {
  const at = (seed: number) => locks.find((l) => l.seed === seed);
  const used = (except: number | null) => new Set(locks.flatMap((l) => [l.captain, l.pick]).filter((t): t is number => t != null && t !== except));
  const byRank = [...model.T.values()].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || a.team - b.team);
  const byBalls = [...model.T.values()].sort((a, b) => b.balls - a.balls);
  const items = (list: PModelTeam[], current: number | null) => [{ value: "", label: "–" },
    ...list.filter((t) => !used(current).has(t.team)).map((t) => ({ value: String(t.team), label: `${t.team} ${t.name}${t.rank ? ` · rank ${t.rank}` : ""}${t.team === us ? " (us)" : ""}` }))];
  const change = (seed: number, patch: Partial<Locked>) => {
    const cur = at(seed) ?? { seed, captain: null, pick: null };
    const next = { ...cur, ...patch };
    if (next.captain == null) next.pick = null;
    onLocks([...locks.filter((l) => l.seed !== seed), next].sort((a, b) => a.seed - b.seed));
  };
  return (
    <Card title="Alliance selection" control={locks.length ? <button type="button" onClick={() => onLocks([])}>Clear</button> : undefined}>
      <p className="caption keep">Enter each captain and pick as they are announced. Everything below works from them at once: teams taken can't be picked, and seeds not entered yet are filled as captains likely pick.</p>
      <div className="partners-sel">
        {Array.from({ length: nAll }, (_, i) => i + 1).map((seed) => {
          const l = at(seed);
          const mine = l?.captain === us || l?.pick === us;
          return (
            <div key={seed} className={mine ? "partners-seed ours" : "partners-seed"}>
              <span className="partners-seedno">{seed}</span>
              <Dropdown label={`Seed ${seed} captain`} value={l?.captain != null ? String(l.captain) : ""} placeholder="Captain"
                items={items(byRank, l?.captain ?? null)} onChange={(v) => change(seed, { captain: v ? +v : null })} />
              {l?.captain != null
                ? <Dropdown label={`Seed ${seed} pick`} value={l.pick != null ? String(l.pick) : ""} placeholder="Pick"
                    items={items(byBalls, l.pick)} onChange={(v) => change(seed, { pick: v ? +v : null })} />
                : <span className="caption">Pick after the captain</span>}
            </div>
          );
        })}
      </div>
    </Card>
  );
}
function WithPartner({ ctx, model, sim, partner, onPartner, ourPts, pair, taken }: {
  ctx: Ctx; model: PModel; sim: SimResult; partner: number; onPartner(n: number): void; ourPts: number; pair(key?: string): ReactNode; taken: boolean;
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
  const overlap = t && us.matches.some((m) => m.start && t.matches.some((x) => x.start === m.start));
  return (
    <Card title="With a partner" keepControl control={<Dropdown label="Partner" value={String(partner)} onChange={(v) => onPartner(+v)} items={items} />}>
      {!t ? <p>Unknown team.</p> : taken ? <p>{t.name} is already in an alliance entered under Alliance selection.</p> : !s || !s.possible ? <p>In these simulations {t.name} and we never end up on one alliance: both are picked before either of us can pick.</p> : (
        <>
          <Tiles tiles={[
            ["win the event", pc(s.win / s.possible)],
            ["reach the final", pc(s.fin / s.possible)],
            ["alliance points", `${f0(ourPts + t.pts)}`],
            ["usual seed", topKey(s.seeds) ?? "–"],
          ]} />
          <div className="cols">
            <div className="col">
              <h3 className="partners-h3"><TeamName team={t.team} name={t.name} onOpen={ctx.openTeam} /></h3>
              <ul className="partners-how">
                <li>{f1(t.ballsRaw)} balls a match ({f1(t.auto)} auto, {f1(t.tele)} teleop) over {t.n} scouted match{t.n === 1 ? "" : "es"}, best {f0(t.best)}.</li>
                <li>Shoots dead-on {pc(t.zone.dead)}, angled {pc(t.zone.angled)}, wide {pc(t.zone.wide)}. {t.zone.dead > 0.6 ? "Mostly straight in front of the Cell: easy for defence to sit on." : "Spreads its shots: harder to defend."}</li>
                <li>Parks {pc(t.park)} of matches. {t.broke ? `Broke down in ${t.broke}.` : "No breakdowns scouted."}</li>
              </ul>
            </div>
            <div className="col">
              <h3 className="partners-h3">Autos together</h3>
              <ul className="partners-how">
                <li>{PARTNER_AUTOS[t.team] ? <>We have an auto written for them: <b>{PARTNER_AUTOS[t.team]}</b>.</> : "We have no auto written for them: run a solo auto and agree start sides."}</li>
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
