import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Ctx } from "../StrategyApp";
import { Dropdown } from "../../shared/components/Dropdown";
import { Card, SortTable, TeamName, Tiles, type Col } from "../parts";
import { PARTNER_AUTOS, buildModel, simInput, unlock, unlockWithKey, type EncFile, type PModel, type PModelTeam, type PartnersData, type Zone } from "../partners/model";
import type { SimParams, SimResult } from "../partners/sim";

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

type Row = { team: PModelTeam; pWin: number; pFin: number; pCan: number; finOpp?: string; alliancePts: number };

function Planner({ ctx, D, onLock }: { ctx: Ctx; D: PartnersData; onLock(): void }) {
  const model = useMemo(() => buildModel(D), [D]);
  const us = model.T.get(D.us)!;
  const measured = us.suppression ? Math.max(0, -us.suppression.mean) : 0;
  const [usBalls, setUsBalls] = useState(() => +model.presets.best.toFixed(1));
  const [params, setParams] = useState<SimParams>({ cong: +measured.toFixed(1), dfn: 0, noisy: true, N: 300, seed: 7 });
  // Each result is kept with the inputs it was run on, so a figure on screen is never mistaken for the new inputs'.
  const want = JSON.stringify([usBalls, params]);
  const [result, setResult] = useState<{ key: string; sim?: SimResult; failed?: string } | null>(null);
  const sim = result?.sim ?? null;
  const running = result?.key !== want;
  const failed = running ? null : result?.failed ?? null;
  const [partner, setPartner] = useState<number | null>(null);
  const withRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const key = JSON.stringify([usBalls, params]);
    const worker = new Worker(new URL("../partners/simWorker.ts", import.meta.url), { type: "module" });
    const timer = setTimeout(() => worker.postMessage(simInput(D, model, usBalls, params)), 250);
    worker.onmessage = (e: MessageEvent<SimResult>) => setResult({ key, sim: e.data });
    worker.onerror = (e) => setResult((r) => ({ key, sim: r?.sim, failed: e.message || "The simulation failed." }));
    return () => { clearTimeout(timer); worker.terminate(); };
  }, [D, model, usBalls, params]);

  const ourPts = usBalls * model.k + us.swarm;
  const rows: Row[] = sim ? Object.entries(sim.partners).flatMap(([p, s]) => {
    const team = model.T.get(+p);
    if (!team || s.possible < sim.N * 0.03) return [];
    return [{ team, pWin: s.win / s.possible, pFin: s.fin / s.possible, pCan: s.possible / sim.N, finOpp: topKey(s.finOpp), alliancePts: ourPts + team.pts }];
  }) : [];
  rows.sort((a, b) => b.pWin - a.pWin);
  const best = rows[0];
  const shown = partner ?? best?.team.team ?? null;
  const seeds = sim?.ourSeeds ?? {};
  const share = (k: number) => (sim ? Object.entries(seeds).reduce((a, [s, c]) => a + (+s <= k ? c : 0), 0) / sim.N : null);
  const median = (() => { if (!sim) return null; let acc = 0; for (const s of Object.keys(seeds).map(Number).sort((a, b) => a - b)) { acc += seeds[s]; if (acc >= sim.N / 2) return s; } return null; })();
  const name = (n: number) => model.T.get(n)?.name;
  const team = (n: number) => <TeamName team={n} name={name(n)} onOpen={ctx.openTeam} />;
  const pair = (key?: string) => (key ? <span className="partners-pair">{key.split("+").map((n) => <span key={n}>{team(+n)}</span>)}</span> : "–");
  const pick = (n: number) => { setPartner(n); withRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }); };

  const cols: Col<Row>[] = [
    { key: "team", label: "Partner", value: (r) => r.team.team, natural: "asc", show: (r) => <>{team(r.team.team)}{PARTNER_AUTOS[r.team.team] && <span className="tag">our auto</span>}</> },
    { key: "win", label: "Win if paired", num: true, value: (r) => r.pWin, show: (r) => <Meter v={r.pWin} />, title: "Our chance to win the event when this alliance forms" },
    { key: "fin", label: "Final", num: true, value: (r) => r.pFin, show: (r) => pc(r.pFin), title: "Our chance to reach the final when this alliance forms" },
    { key: "can", label: "Can pair", num: true, value: (r) => r.pCan, show: (r) => pc(r.pCan), title: "How often both teams are still free when one of us picks. It does not mean they would pick us" },
    { key: "balls", label: "Balls / match", num: true, value: (r) => r.team.ballsRaw, show: (r) => <>{f1(r.team.ballsRaw)}{r.team.n < 2 && <small className="place"> {r.team.n} scouted</small>}</> },
    { key: "zone", label: "Where they shoot", value: (r) => r.team.zone.dead, natural: "asc", show: (r) => <Zones z={r.team.zone} />, title: "Share of balls scored dead-on (red), angled (amber), wide (green) and from mid-field (grey). Dead-on shooters are easy to defend" },
    { key: "pts", label: "Alliance pts", num: true, value: (r) => r.alliancePts, show: (r) => f0(r.alliancePts), title: "Expected points a match for us and them" },
    { key: "opp", label: "Likeliest final opponent", value: (r) => r.finOpp ?? "", show: (r) => pair(r.finOpp) },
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

      {sim && (
        <Card title="Who to partner with">
          <Tiles tiles={[
            ["best partner", best ? name(best.team.team) : "–"],
            ["we win with them", best ? pc(best.pWin) : "–"],
            ["our seed, median", median ?? "–"],
            [`we captain (top ${sim.nAll})`, pc(share(sim.nAll))],
          ]} />
          <SortTable label="Partners" rows={rows} cols={cols} initial={{ key: "win", dir: "desc" }} rowKey={(r) => r.team.team} onRow={(r) => pick(r.team.team)} />
          <p className="caption keep">Every number comes from our scouting at {D.event.name} ({D.observations} reports): balls scored, where from, and parking. Tap a row for that partner's matchups; tap a team to open it.</p>
        </Card>
      )}

      <div ref={withRef}>
        {sim && shown != null && <WithPartner ctx={ctx} model={model} sim={sim} partner={shown} onPartner={setPartner} ourPts={ourPts} pair={pair} />}
      </div>

      <Card title="How it works">
        <ul className="partners-how">
          <li>Strength is the balls our scouts saw each robot score per match, not OPR. A team with few scouted matches is pulled towards the field average ({f1(model.fieldMean)} balls).</li>
          <li>Over {D.calibration.alliances} alliances with both robots scouted, scouted balls track the official Hive points with a correlation of {D.calibration.corr.toFixed(2)}. A ball is worth {f1(D.calibration.pointsPerBall)} points; about {f1(1 / D.calibration.tipsPerBall)} balls earn a tip.</li>
          <li>A robot varies by about {f1(D.spread.within)} balls from match to match, and each simulated match draws from that.</li>
          <li>Our own figure is the first slider. Our scouted average ({f1(us.ballsRaw)}) includes the match we broke down.</li>
          <li>Congestion: robots facing us scored {us.suppression ? f1(-us.suppression.mean) : "–"} fewer teleop balls than in their other matches ({us.suppression?.n ?? 0} samples, a small sample).</li>
          <li>Each simulated event plays the remaining qualifications (win, SWARM and POLLINATOR ranking points), ranks the teams, lets captains pick, then plays the double-elimination playoffs with a best-of-3 final.</li>
          <li>Not modelled: friendships between teams, robots breaking in the playoffs, and declined picks.</li>
        </ul>
        <p className="caption keep">Data built {D.builtAt.slice(0, 16).replace("T", " ")} UTC.</p>
      </Card>
    </div>
  );
}

function WithPartner({ ctx, model, sim, partner, onPartner, ourPts, pair }: {
  ctx: Ctx; model: PModel; sim: SimResult; partner: number; onPartner(n: number): void; ourPts: number; pair(key?: string): ReactNode;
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
      {!t ? <p>Unknown team.</p> : !s || !s.possible ? <p>In these simulations {t.name} and we never end up on one alliance: both are picked before either of us can pick.</p> : (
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
