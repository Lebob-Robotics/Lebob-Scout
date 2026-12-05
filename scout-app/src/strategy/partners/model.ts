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
  matches: PMatch[];
};
export type PartnersData = {
  event: { code: string; name: string }; us: number; builtAt: string; observations: number;
  // Official Hive and Cell points per scouted ball, and tips per ball, over alliances with both robots scouted.
  calibration: { pointsPerBall: number; tipsPerBall: number; alliances: number; corr: number };
  // A robot's match-to-match spread in balls, and the spread between robots.
  spread: { within: number; between: number };
  teams: PTeam[];
  schedule: { match: number; red: number[]; blue: number[]; played: boolean }[];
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
  // Balls per match pulled towards the field average by how few matches were scouted.
  balls: number; pts: number;
};
export type PModel = { T: Map<number, PModelTeam>; fieldMean: number; k: number; us: number; presets: { best: number; healthyAvg: number; scouted: number } };

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const avgOf = (xs: (number | null)[]) => avg(xs.filter((x): x is number => x != null));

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
      // SWARM points: 3 for leaving, 5 for each park, as scouted; an unscouted robot gets an average 8.
      swarm: ms.length ? 3 * (avgOf(ms.map((m) => m.leave)) ?? 0) + 5 * (avgOf(ms.map((m) => m.autoPark)) ?? 0) + 5 * (avgOf(ms.map((m) => m.teleopPark)) ?? 0) : 8,
      park: avgOf(ms.map((m) => m.teleopPark)), broke: ms.filter((m) => m.brokeDown).length, space,
      balls: 0, pts: 0,
    });
  }
  const scouted = [...T.values()].filter((t) => t.n);
  const fieldMean = avg(scouted.map((t) => t.ballsRaw ?? 0)) ?? 0;
  const k = D.calibration.pointsPerBall;
  for (const t of T.values()) {
    t.balls = t.n ? (t.n * (t.ballsRaw ?? 0) + shrink * fieldMean) / (t.n + shrink) : fieldMean;
    t.pts = t.balls * k + t.swarm;
  }
  const us = T.get(D.us);
  const healthy = (us?.matches ?? []).filter((m) => !m.brokeDown).map((m) => m.auto + m.tele);
  const scoutedUs = us?.ballsRaw ?? fieldMean;
  return {
    T, fieldMean, k, us: D.us,
    presets: { best: healthy.length ? Math.max(...healthy) : scoutedUs, healthyAvg: avg(healthy) ?? scoutedUs, scouted: scoutedUs },
  };
}

export function simInput(D: PartnersData, model: PModel, usBalls: number, params: SimParams, locked: Locked[] = []): SimInput {
  const M: SimInput["M"] = {};
  for (const [n, t] of model.T) M[n] = { balls: n === D.us ? usBalls : t.balls, dead: t.zone.dead, swarm: t.swarm, space: t.space };
  const rankings: SimInput["rankings"] = {};
  for (const t of D.teams) rankings[t.team] = { rs: t.rs, avgPts: t.avgPts, played: t.played };
  return { M, us: D.us, k: D.calibration.pointsPerBall, kTips: D.calibration.tipsPerBall, sd: D.spread.within, rankings,
    remaining: D.schedule.filter((m) => !m.played).map((m) => ({ red: m.red, blue: m.blue })), params, locked };
}

// Autos we have written for one partner (Lebob-BioBuzz-sydney, auto/).
export const PARTNER_AUTOS: Record<number, string> = { 23636: "Bees Synergy (no park)", 11148: "Greybacks Synergy" };
