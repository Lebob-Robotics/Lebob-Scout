// The Partners tab's data: a file of our scouting at one event (balls scored, where from, parking), encrypted with the
// team password because the public page is public. Built by scoutingAIP's tools/alliances_data.py and
// tools/alliances_encrypt.mjs. Decrypted in the browser with WebCrypto; the password never leaves the page.
import type { Locked, SimInput, SimParams } from "./sim";

export type PMatch = {
  match: number; alliance: "red" | "blue"; auto: number; tele: number; volleys: number;
  leave: number | null; autoPark: number | null; teleopPark: number | null; brokeDown: boolean | null; start: string | null;
  // Squares as tapped, blue mirrored onto red's side: column C in rows 1 and 6 is straight in front of a Cell.
  shots: Record<string, number>; intakes: Record<string, number>; skill: number | null; speed: number | null;
};
export type PTeam = {
  team: number; name: string; rank: number | null; rs: number | null; avgPts: number | null; played: number | null;
  // Balls the team scored per teleop in matches against us, less its usual (negative: we held it down).
  suppression: { mean: number; n: number } | null;
  // From the official scores of every event in the country this season: points the team takes off its opponents'
  // score (defence and getting in the way), and its own auto points over the average alliance's half.
  season?: { def: number; auto: number; n: number } | null;
  matches: PMatch[];
};
export type PartnersData = {
  event: { code: string; name: string }; us: number; builtAt: string; observations: number;
  // Official Hive and Cell points per scouted ball, and tips per ball, over alliances with both robots scouted.
  calibration: { pointsPerBall: number; tipsPerBall: number; alliances: number; corr: number };
  // A robot's match-to-match spread in balls, and the spread between robots.
  spread: { within: number; between: number };
  // autoClash: official auto points an alliance loses per point of its weaker robot's auto, as both want the same
  // balls and spots (0.65 over 692 alliances at 12 events, ± 0.18).
  season?: { events: number; alliances: number; autoClash: number; autoMean: number } | null;
  teams: PTeam[];
  schedule: { match: number; red: number[]; blue: number[]; played: boolean; redScore?: number | null; blueScore?: number | null }[];
};
export type EncFile = { v: number; kdf: string; iterations: number; salt: string; iv: string; data: string };

const b64d = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b64e = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b)));

export async function unlock(password: string, enc: EncFile): Promise<{ data: PartnersData; rawKey: string }> {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: b64d(enc.salt), iterations: enc.iterations },
    base, { name: "AES-GCM", length: 256 }, true, ["decrypt"]);
  const data = await openWith(key, enc);
  return { data, rawKey: b64e(await crypto.subtle.exportKey("raw", key)) };
}
export async function unlockWithKey(rawKey: string, enc: EncFile): Promise<PartnersData> {
  const key = await crypto.subtle.importKey("raw", b64d(rawKey), "AES-GCM", false, ["decrypt"]);
  return openWith(key, enc);
}
async function openWith(key: CryptoKey, enc: EncFile): Promise<PartnersData> {
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64d(enc.iv) }, key, b64d(enc.data));
  return JSON.parse(new TextDecoder().decode(plain)) as PartnersData;
}

export type Zone = "dead" | "angled" | "wide" | "mid";
export const zoneOf = (sq: string): Zone => ("16".includes(sq.slice(1)) ? (({ C: "dead", B: "angled" } as Record<string, Zone>)[sq[0]] ?? "wide") : "mid");

export type PModelTeam = PTeam & {
  n: number; ballsRaw: number | null; best: number | null; auto: number | null; tele: number | null; volleys: number | null;
  zone: Record<Zone, number>; swarm: number; park: number | null; broke: number;
  // Where it spends the match: squares it shoots and collects from, as shares adding to 1.
  space: Record<string, number>;
  // Balls per match pulled towards the field average by how few matches were scouted; autoBalls the same for auto.
  balls: number; pts: number; autoBalls: number;
  // Points the team takes off its opponents' score, from the season's official scores (0 without them).
  def: number;
};
// An alliance's official score from its two robots' balls B: k·ceil·(1 − e^(−B/ceil)), plus parking. Two strong robots
// share one supply of balls, so their total levels off; ceil is Infinity (a straight k·B) when the scores don't show it.
// marginSd: how far real match margins land from the predicted ones, each match predicted from the teams' other matches.
export type ScoreFit = { k: number; ceil: number; marginSd: number; alliances: number; games: number; maxBalls: number };
export type PModel = {
  T: Map<number, PModelTeam>; fieldMean: number; k: number; us: number; fit: ScoreFit; clash: number;
  presets: { best: number; healthyAvg: number; scouted: number };
};
export const allianceBallPts = (fit: Pick<ScoreFit, "k" | "ceil">, balls: number) =>
  (Number.isFinite(fit.ceil) ? fit.k * fit.ceil * (1 - Math.exp(-balls / fit.ceil)) : fit.k * balls);
const CEILINGS = [40, 50, 60, 70, 80, 90, 100, 120, 150, 200, 300, Infinity];
// Too few alliances or matches and the fits are noise: keep the straight line and the robots' own spread.
const MIN_ALLIANCES = 15, MIN_GAMES = 8;

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const avgOf = (xs: (number | null)[]) => avg(xs.filter((x): x is number => x != null));

// SWARM points: 3 for leaving, 5 for each park, as scouted; an unscouted robot gets an average 8.
const swarmOf = (ms: PMatch[]) => (ms.length ? 3 * (avgOf(ms.map((m) => m.leave)) ?? 0) + 5 * (avgOf(ms.map((m) => m.autoPark)) ?? 0) + 5 * (avgOf(ms.map((m) => m.teleopPark)) ?? 0) : 8);
const ballsOf = (ms: PMatch[], shrink: number, fieldMean: number, part: (m: PMatch) => number = (m) => m.auto + m.tele) =>
  (ms.length ? (ms.reduce((a, m) => a + part(m), 0) + shrink * fieldMean) / (ms.length + shrink) : fieldMean);
const autoOf = (m: PMatch) => m.auto;
// An alliance's balls with its two autos clashing: the weaker auto's balls count only (1 − clash).
export const allianceBalls = (balls: number[], autos: number[], clash: number) =>
  balls.reduce((a, b) => a + b, 0) - (autos.length > 1 ? clash * Math.max(0, Math.min(...autos)) : 0);

function fitScores(D: PartnersData, shrink: number, fieldMean: number, fieldAuto: number, clash: number): ScoreFit {
  const byTeam = new Map(D.teams.map((t) => [t.team, t.matches]));
  const def = new Map(D.teams.map((t) => [t.team, t.season?.def ?? 0]));
  const played = D.schedule.filter((s) => s.played && s.redScore != null && s.blueScore != null);
  const sides = (s: (typeof played)[number]) => [[s.red, s.redScore!], [s.blue, s.blueScore!]] as const;
  const rows: { B: number; w: number; y: number }[] = [];
  for (const s of played) for (const [al, y] of sides(s)) {
    const ms = al.map((t) => byTeam.get(t)?.find((m) => m.match === s.match));
    if (ms.every(Boolean)) rows.push({ B: ms.reduce((a, m) => a + m!.auto + m!.tele, 0), w: ms.reduce((a, m) => a + swarmOf([m!]), 0), y });
  }
  let fit = { k: D.calibration.pointsPerBall, ceil: Infinity };
  if (rows.length >= MIN_ALLIANCES) {
    let best = Infinity;
    for (const ceil of CEILINGS) {
      const xs = rows.map((r) => allianceBallPts({ k: 1, ceil }, r.B));
      const k = rows.reduce((a, r, i) => a + xs[i] * (r.y - r.w), 0) / (xs.reduce((a, x) => a + x * x, 0) || 1);
      const sse = rows.reduce((a, r, i) => a + (r.y - r.w - k * xs[i]) ** 2, 0);
      if (sse < best) { best = sse; fit = { k, ceil }; }
    }
  }
  const floor = 2 * D.calibration.pointsPerBall * D.spread.within;
  const errs: number[] = [];
  for (const s of played) {
    const pred = sides(s).map(([al], i) => {
      const ms = al.map((t) => (byTeam.get(t) ?? []).filter((m) => m.match !== s.match));
      const B = allianceBalls(ms.map((x) => ballsOf(x, shrink, fieldMean)), ms.map((x) => ballsOf(x, shrink, fieldAuto, autoOf)), clash);
      const opp = (i ? s.red : s.blue).reduce((a, t) => a + (def.get(t) ?? 0), 0);
      return allianceBallPts(fit, B) + ms.reduce((a, x) => a + swarmOf(x), 0) - opp;
    });
    errs.push(s.redScore! - s.blueScore! - (pred[0] - pred[1]));
  }
  const rms = errs.length >= MIN_GAMES ? Math.sqrt(errs.reduce((a, e) => a + e * e, 0) / errs.length) : 0;
  return { ...fit, marginSd: Math.max(floor, rms), alliances: rows.length, games: errs.length, maxBalls: Math.max(0, ...rows.map((r) => r.B)) };
}

export function buildModel(D: PartnersData): PModel {
  const shrink = (D.spread.within ** 2) / (D.spread.between ** 2);
  const T = new Map<number, PModelTeam>();
  for (const t of D.teams) {
    const ms = t.matches;
    const balls = ms.map((m) => m.auto + m.tele);
    const zones: Record<Zone, number> = { dead: 0, angled: 0, wide: 0, mid: 0 };
    const used: Record<string, number> = {};
    for (const m of ms) {
      for (const [sq, n] of Object.entries(m.shots)) { zones[zoneOf(sq)] += n; used[sq] = (used[sq] ?? 0) + n; }
      for (const [sq, n] of Object.entries(m.intakes)) used[sq] = (used[sq] ?? 0) + n;
    }
    const zt = Object.values(zones).reduce((a, b) => a + b, 0) || 1;
    const ut = Object.values(used).reduce((a, b) => a + b, 0);
    const space = ut ? Object.fromEntries(Object.entries(used).map(([sq, n]) => [sq, n / ut])) : {};
    T.set(t.team, {
      ...t, n: ms.length, ballsRaw: avg(balls), best: balls.length ? Math.max(...balls) : null,
      auto: avg(ms.map((m) => m.auto)), tele: avg(ms.map((m) => m.tele)), volleys: avg(ms.map((m) => m.volleys)),
      zone: { dead: zones.dead / zt, angled: zones.angled / zt, wide: zones.wide / zt, mid: zones.mid / zt },
      swarm: swarmOf(ms),
      park: avgOf(ms.map((m) => m.teleopPark)), broke: ms.filter((m) => m.brokeDown).length, space,
      balls: 0, pts: 0, autoBalls: 0, def: t.season?.def ?? 0,
    });
  }
  const scouted = [...T.values()].filter((t) => t.n);
  const fieldMean = avg(scouted.map((t) => t.ballsRaw ?? 0)) ?? 0;
  const fieldAuto = avg(scouted.map((t) => t.auto ?? 0)) ?? 0;
  const k = D.calibration.pointsPerBall;
  for (const t of T.values()) {
    t.balls = ballsOf(t.matches, shrink, fieldMean);
    t.autoBalls = ballsOf(t.matches, shrink, fieldAuto, autoOf);
    t.pts = t.balls * k + t.swarm;
  }
  const clash = D.season?.autoClash ?? 0;
  const us = T.get(D.us);
  const healthy = (us?.matches ?? []).filter((m) => !m.brokeDown).map((m) => m.auto + m.tele);
  const scoutedUs = us?.ballsRaw ?? fieldMean;
  return {
    T, fieldMean, k, us: D.us, clash, fit: fitScores(D, shrink, fieldMean, fieldAuto, clash),
    presets: { best: healthy.length ? Math.max(...healthy) : scoutedUs, healthyAvg: avg(healthy) ?? scoutedUs, scouted: scoutedUs },
  };
}

export function simInput(D: PartnersData, model: PModel, usBalls: number, params: SimParams, locked: Locked[] = []): SimInput {
  const M: SimInput["M"] = {};
  const us = model.T.get(D.us);
  for (const [n, t] of model.T) {
    // A different figure for our balls scales our auto with it.
    const auto = n === D.us && us && us.balls > 0 ? (t.autoBalls * usBalls) / us.balls : t.autoBalls;
    M[n] = { balls: n === D.us ? usBalls : t.balls, auto, def: t.def, swarm: t.swarm };
  }
  const rankings: SimInput["rankings"] = {};
  for (const t of D.teams) rankings[t.team] = { rs: t.rs, avgPts: t.avgPts, played: t.played };
  return { M, us: D.us, k: D.calibration.pointsPerBall, kTips: D.calibration.tipsPerBall, sd: D.spread.within, fit: model.fit, clash: model.clash, rankings,
    remaining: D.schedule.filter((m) => !m.played).map((m) => ({ red: m.red, blue: m.blue })), params, locked };
}

// Autos we have written for one partner (Lebob-BioBuzz-sydney, auto/).
export const PARTNER_AUTOS: Record<number, string> = { 23636: "Bees Synergy (no park)", 11148: "Greybacks Synergy", 18359: "Pymble Synergy" };
