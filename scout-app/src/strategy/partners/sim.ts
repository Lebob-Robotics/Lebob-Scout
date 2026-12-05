// Monte Carlo of the rest of qualification, alliance selection and the playoff bracket, for the Partners tab.
// Team strength is scouted balls per match (see partners/model.ts); points per ball and the match-to-match spread come
// from comparing our scouting with official scores.

// `space`: where the robot spends the match (squares it shoots and collects from), as shares adding to 1.
export type SimTeam = { balls: number; dead: number; swarm: number; space: Record<string, number> };
// A real alliance as selection happens: the captain once announced, the pick once made.
export type Locked = { seed: number; captain: number | null; pick: number | null };
export type SimRank = { rs: number | null; avgPts: number | null; played: number | null };
export type SimParams = {
  // Balls each robot facing us loses to our congestion, in every match.
  cong: number;
  // Share of a robot's dead-on balls lost to defence in the playoffs.
  dfn: number;
  // Other captains take the best free robot 60% of the time, else the 2nd or 3rd best.
  noisy: boolean;
  // Share of both partners' balls lost when their space overlaps completely (0 when they share none).
  space: number;
  N: number; seed: number;
};
export type SimInput = {
  M: Record<number, SimTeam>; us: number; k: number; kTips: number; sd: number;
  // Alliance points from balls (levelling off at a ceiling) and the real spread of match margins; see partners/model.ts.
  fit: { k: number; ceil: number; marginSd: number };
  rankings: Record<number, SimRank>; remaining: { red: number[]; blue: number[] }[]; params: SimParams;
  locked: Locked[];
};
export type Opp = { met: number; won: number; p: number };
export type PartnerStats = {
  possible: number; win: number; fin: number; seeds: Record<number, number>;
  opp: Record<string, Opp>; r1: Record<string, number>; finOpp: Record<string, number>;
};
// `winners` and `finalists`: how often each alliance ("a+b") won or reached the final, with us left to the captains.
export type SimResult = {
  N: number; nAll: number; ourSeeds: Record<number, number>; partners: Record<number, PartnerStats>;
  winners: Record<string, number>; finalists: Record<string, number>; ms?: number;
};

type Src = number | ["W" | "L", string];
const BRACKET8: [string, Src, Src][] = [["M1", 1, 8], ["M2", 4, 5], ["M3", 2, 7], ["M4", 3, 6], ["M5", ["L", "M1"], ["L", "M2"]], ["M6", ["L", "M3"], ["L", "M4"]],
  ["M7", ["W", "M1"], ["W", "M2"]], ["M8", ["W", "M3"], ["W", "M4"]], ["M9", ["L", "M7"], ["W", "M6"]], ["M10", ["L", "M8"], ["W", "M5"]],
  ["M11", ["W", "M7"], ["W", "M8"]], ["M12", ["W", "M10"], ["W", "M9"]], ["M13", ["L", "M11"], ["W", "M12"]], ["F", ["W", "M11"], ["W", "M13"]]];
const BRACKET4: [string, Src, Src][] = [["M1", 1, 4], ["M2", 2, 3], ["M3", ["L", "M1"], ["L", "M2"]], ["M4", ["W", "M1"], ["W", "M2"]], ["M5", ["L", "M4"], ["W", "M3"]], ["F", ["W", "M4"], ["W", "M5"]]];
const BRACKET2: [string, Src, Src][] = [["F", 1, 2]];
const R1_8: Record<number, number> = { 1: 8, 8: 1, 2: 7, 7: 2, 3: 6, 6: 3, 4: 5, 5: 4 };

export function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const gauss = (r: () => number) => { let u = 0, v = 0; while (!u) u = r(); while (!v) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const erf = (x: number) => { const t = 1 / (1 + 0.3275911 * Math.abs(x)); const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return x >= 0 ? y : -y; };
// Shares of two robots' time spent on the same squares, 0 to 1.
export const overlap = (a: Record<string, number>, b: Record<string, number>) =>
  Object.entries(a).reduce((s, [sq, v]) => s + Math.min(v, b[sq] ?? 0), 0);

export const allianceCount = (n: number) => (n <= 10 ? 2 : n <= 20 ? 4 : n <= 40 ? 6 : 8);

export function simulate(inp: SimInput): SimResult {
  const { M, us, k, kTips, sd, fit, rankings, remaining, params, locked } = inp;
  const ballPts = (b: number) => (Number.isFinite(fit.ceil) ? fit.k * fit.ceil * (1 - Math.exp(-b / fit.ceil)) : fit.k * b);
  // The margin spread the robots' own ball spread doesn't explain (fouls, auto, a team's true level), drawn per alliance.
  const extraSd = Math.sqrt(Math.max(0, fit.marginSd ** 2 - (2 * k * sd) ** 2) / 2);
  const { cong, dfn, noisy, N, seed, space } = params;
  const teams = Object.keys(M).map(Number);
  const r = rng(seed || 1);
  const nAll = allianceCount(teams.length);
  const br = nAll === 2 ? BRACKET2 : nAll === 4 ? BRACKET4 : BRACKET8;
  const facing = (al: number[], opp: number[]) => opp.includes(us) && !al.includes(us);
  const ovCache = new Map<string, number>();
  const shared = (al: number[]) => {
    if (al.length < 2 || !space) return 0;
    const key = al.join();
    let o = ovCache.get(key);
    if (o === undefined) { o = M[al[0]] && M[al[1]] ? overlap(M[al[0]].space, M[al[1]].space) : 0; ovCache.set(key, o); }
    return o;
  };
  const ballsAdj = (t: number, b: number, al: number[], opp: number[], playoff: boolean) => {
    b *= 1 - space * shared(al);
    if (facing(al, opp)) b = Math.max(0, b - cong);
    if (playoff) b -= dfn * M[t].dead * b;
    return b;
  };
  const meanScore = (al: number[], opp: number[]) => ballPts(al.reduce((s, t) => s + ballsAdj(t, M[t].balls, al, opp, true), 0)) + al.reduce((s, t) => s + M[t].swarm, 0);
  const pairCache = new Map<string, number>();
  const pBeats = (a: number[], b: number[]) => {
    const key = `${a.join()}|${b.join()}`;
    let p = pairCache.get(key);
    if (p === undefined) { const z = (meanScore(a, b) - meanScore(b, a)) / fit.marginSd; p = 0.5 * (1 + erf(z / Math.SQRT2)); pairCache.set(key, p); }
    return p;
  };
  const seeding = () => {
    const rp: Record<number, number> = {}, pts: Record<number, number> = {}, n: Record<number, number> = {};
    for (const t of teams) { const q = rankings[t] ?? { rs: 0, avgPts: 0, played: 0 }; n[t] = q.played ?? 0; rp[t] = (q.rs ?? 0) * n[t]; pts[t] = (q.avgPts ?? 0) * n[t]; }
    for (const m of remaining) {
      const sides = ([[m.red, m.blue], [m.blue, m.red]] as const).map(([al, opp]) => {
        let b = 0, w = 0;
        for (const t of al) { if (!M[t]) continue; b += ballsAdj(t, Math.max(0, M[t].balls + sd * gauss(r)), al, opp, false); w += M[t].swarm; }
        return { al, b, w, tot: ballPts(b) + w + extraSd * gauss(r) };
      });
      for (const [s, o] of [[sides[0], sides[1]], [sides[1], sides[0]]]) {
        const got = (s.tot > o.tot ? 3 : s.tot === o.tot ? 1 : 0) + Number(s.w >= 16) + Number(s.b * kTips >= 4) + Number(s.b * kTips >= 7);
        for (const t of s.al) if (t in rp) { rp[t] += got; pts[t] += s.tot; n[t] += 1; }
      }
    }
    const per = (x: Record<number, number>, t: number) => x[t] / Math.max(1, n[t]);
    return teams.slice().sort((a, b) => (per(rp, b) - per(rp, a)) || (per(pts, b) - per(pts, a)));
  };
  const lockBySeed = new Map(locked.filter((l) => l.seed >= 1 && l.seed <= nAll && l.captain != null).map((l) => [l.seed, l]));
  const lockedTeams = new Set([...lockBySeed.values()].flatMap((l) => [l.captain, l.pick]).filter((t): t is number => t != null));
  const select = (order: number[], forced: Record<number, number>) => {
    const pool = order.filter((t) => !lockedTeams.has(t)), als: number[][] = [];
    while (als.length < nAll && (pool.length || lockBySeed.has(als.length + 1))) {
      const L = lockBySeed.get(als.length + 1);
      if (L?.captain != null && L.pick != null) { als.push([L.captain, L.pick].sort((a, b) => a - b)); continue; }
      // A pick is only entered once its captain is, so a lock is the captain alone or both.
      const cap = L?.captain ?? pool.shift();
      if (cap == null) break;
      let pick: number;
      if (forced[cap] && pool.includes(forced[cap])) pick = forced[cap];
      else {
        const ch = pool.filter((t) => t !== us || forced[cap] === us).sort((a, b) => M[b].balls - M[a].balls);
        const list = ch.length ? ch : pool.slice();
        if (!list.length) { als.push([cap]); break; }
        if (noisy) {
          const w = [0.6, 0.25, 0.15].slice(0, Math.min(3, list.length));
          let x = r() * w.reduce((a, b) => a + b, 0), i = 0;
          while (x > w[i] && i < w.length - 1) { x -= w[i]; i++; }
          pick = list[i];
        } else pick = list[0];
      }
      pool.splice(pool.indexOf(pick), 1);
      als.push([cap, pick].sort((a, b) => a - b));
    }
    return als;
  };
  const bracket = (als: number[][], idx: number, log: { opp: number; won: boolean }[]) => {
    const res: Record<string, [number | null, number | null]> = {};
    const src = (x: Src): number | null => (typeof x === "number" ? (x - 1 < als.length ? x - 1 : null) : (res[x[1]] ? res[x[1]][x[0] === "W" ? 0 : 1] : null));
    for (const [mid, a, b] of br) {
      const A = src(a), B = src(b);
      if (A == null || B == null) { res[mid] = [A ?? B, null]; continue; }
      let win: number;
      if (mid === "F") { let wa = 0, wb = 0; while (wa < 2 && wb < 2) { if (r() < pBeats(als[A], als[B])) wa++; else wb++; } win = wa === 2 ? A : B; }
      else win = r() < pBeats(als[A], als[B]) ? A : B;
      res[mid] = [win, win === A ? B : A];
      if (A === idx || B === idx) log.push({ opp: A === idx ? B : A, won: win === idx });
    }
    return res.F;
  };
  const partners: Record<number, PartnerStats> = {};
  for (const p of teams) if (p !== us) partners[p] = { possible: 0, win: 0, fin: 0, seeds: {}, opp: {}, r1: {}, finOpp: {} };
  const ourSeeds: Record<number, number> = {};
  const winners: Record<string, number> = {}, finalists: Record<string, number> = {};
  const reps = 8;
  // A team already in a full real alliance can't join ours, and a full alliance of ours has only its own partner.
  const fullWith = new Map<number, number>();
  for (const l of lockBySeed.values()) if (l.captain != null && l.pick != null) { fullWith.set(l.captain, l.pick); fullWith.set(l.pick, l.captain); }
  const canPair = (p: number) => (fullWith.has(us) ? fullWith.get(us) === p : !fullWith.has(p));
  for (let s = 0; s < N; s++) {
    const order = seeding();
    const pos: Record<number, number> = {};
    order.forEach((t, i) => { pos[t] = i + 1; });
    ourSeeds[pos[us]] = (ourSeeds[pos[us]] ?? 0) + 1;
    const base = select(order, {});
    for (let b = 0; b < reps; b++) {
      const [w, l] = bracket(base, -1, []);
      if (w != null) { const key = base[w].join("+"); winners[key] = (winners[key] ?? 0) + 1 / reps; finalists[key] = (finalists[key] ?? 0) + 1 / reps; }
      if (l != null) { const key = base[l].join("+"); finalists[key] = (finalists[key] ?? 0) + 1 / reps; }
    }
    for (const p in partners) {
      const pn = +p;
      if (!canPair(pn)) continue;
      // With no real alliances yet, a pair can only form if one of us is a captain.
      if (!lockBySeed.size && Math.min(pos[us], pos[pn]) > nAll) continue;
      const als = select(order, { [us]: pn, [pn]: us });
      const idx = als.findIndex((a) => a.includes(us) && a.includes(pn));
      if (idx < 0) continue;
      const st = partners[pn];
      st.possible++; st.seeds[idx + 1] = (st.seeds[idx + 1] ?? 0) + 1;
      if (nAll === 8) { const o = als[R1_8[idx + 1] - 1]; if (o) { const key = o.join("+"); st.r1[key] = (st.r1[key] ?? 0) + 1; } }
      for (let b = 0; b < reps; b++) {
        const log: { opp: number; won: boolean }[] = [];
        const [w, l] = bracket(als, idx, log);
        if (w === idx) st.win += 1 / reps;
        if (w === idx || l === idx) {
          st.fin += 1 / reps;
          const fo = w === idx ? l : w;
          if (fo != null) { const key = als[fo].join("+"); st.finOpp[key] = (st.finOpp[key] ?? 0) + 1 / reps; }
        }
        for (const g of log) {
          const key = als[g.opp].join("+");
          const o = st.opp[key] ?? (st.opp[key] = { met: 0, won: 0, p: pBeats(als[idx], als[g.opp]) });
          o.met += 1 / reps; o.won += Number(g.won) / reps;
        }
      }
    }
  }
  return { N, nAll, ourSeeds, partners, winners, finalists };
}
