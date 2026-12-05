import { describe, expect, it } from "vitest";
import { buildModel, simInput, unlock, unlockWithKey, zoneOf, type EncFile, type PMatch, type PartnersData } from "./model";
import { allianceCount, overlap, simulate, type Locked } from "./sim";

const match = (n: number, balls: number, extra: Partial<PMatch> = {}): PMatch => ({
  match: n, alliance: "red", auto: 0, tele: balls, volleys: 1, leave: 1, autoPark: 0, teleopPark: 1, brokeDown: false, start: "C6",
  shots: { C1: balls }, intakes: {}, skill: null, speed: null, ...extra,
});
const data = (teams: { team: number; balls: number[] }[], us = 1): PartnersData => ({
  event: { code: "TEST", name: "Test" }, us, builtAt: "2026-12-05T00:00:00Z", observations: 0,
  calibration: { pointsPerBall: 2.6, tipsPerBall: 0.12, alliances: 10, corr: 0.9 },
  spread: { within: 7, between: 12 },
  teams: teams.map(({ team, balls }) => ({ team, name: `T${team}`, rank: null, rs: null, avgPts: null, played: 0, suppression: null, matches: balls.map((b, i) => match(i + 1, b)) })),
  schedule: [],
});

async function encrypt(obj: unknown, password: string): Promise<EncFile> {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 1000 }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(obj)));
  const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...(b instanceof Uint8Array ? b : new Uint8Array(b))));
  return { v: 1, kdf: "PBKDF2-SHA256", iterations: 1000, salt: b64(salt), iv: b64(iv), data: b64(ct) };
}

describe("partners model", () => {
  it("sorts squares into zones, red's side", () => {
    expect(zoneOf("C1")).toBe("dead");
    expect(zoneOf("C6")).toBe("dead");
    expect(zoneOf("B6")).toBe("angled");
    expect(zoneOf("E1")).toBe("wide");
    expect(zoneOf("C3")).toBe("mid");
  });

  it("pulls a team with few matches towards the field average", () => {
    const m = buildModel(data([{ team: 1, balls: [20] }, { team: 2, balls: [50] }, { team: 3, balls: [10, 10, 10, 10] }]));
    const mean = (20 + 50 + 10) / 3;
    expect(m.fieldMean).toBeCloseTo(mean);
    const one = m.T.get(2)!, four = m.T.get(3)!;
    expect(one.balls).toBeLessThan(50);
    expect(one.balls).toBeGreaterThan(mean);
    // More matches, less pull.
    expect(Math.abs(four.balls - 10)).toBeLessThan(Math.abs(one.balls - 50));
    expect(one.zone.dead).toBe(1);
    expect(one.swarm).toBe(3 + 5);
  });

  it("leaves broken matches out of our presets", () => {
    const D = data([{ team: 1, balls: [20, 30] }, { team: 2, balls: [10] }]);
    D.teams[0].matches.push(match(3, 2, { brokeDown: true }));
    const m = buildModel(D);
    expect(m.presets.best).toBe(30);
    expect(m.presets.healthyAvg).toBe(25);
    expect(m.presets.scouted).toBeCloseTo(52 / 3);
  });

  it("opens only with the right password, and again with the kept key", async () => {
    const D = data([{ team: 1, balls: [20] }]);
    const enc = await encrypt(D, "right");
    await expect(unlock("wrong", enc)).rejects.toBeTruthy();
    const { data: got, rawKey } = await unlock("right", enc);
    expect(got.teams[0].team).toBe(1);
    expect((await unlockWithKey(rawKey, enc)).event.code).toBe("TEST");
  });
});

describe("partners simulation", () => {
  const teams = Array.from({ length: 24 }, (_, i) => ({ team: i + 1, balls: [10 + i, 10 + i] }));
  const D = data(teams, 1);
  D.schedule = [{ match: 1, red: [1, 2], blue: [3, 4], played: false }];
  const m = buildModel(D);
  const run = (seed: number) => simulate(simInput(D, m, 40, { noisy: false, N: 60, seed }));

  it("is repeatable for a seed", () => {
    expect(run(3)).toEqual(run(3));
  });

  it("gives chances between 0 and 1, and a strong partner beats a weak one", () => {
    const out = run(5);
    expect(out.nAll).toBe(allianceCount(24));
    for (const s of Object.values(out.partners)) {
      expect(s.win).toBeLessThanOrEqual(s.fin + 1e-9);
      expect(s.fin).toBeLessThanOrEqual(s.possible + 1e-9);
    }
    const p = (n: number) => out.partners[n].win / out.partners[n].possible;
    expect(p(24)).toBeGreaterThan(p(2));
  });
});

describe("partners simulation with real alliances", () => {
  const teams = Array.from({ length: 24 }, (_, i) => ({ team: i + 1, balls: [10 + i, 10 + i] }));
  const D = data(teams, 1);
  const m = buildModel(D);
  const base = { noisy: false, N: 40, seed: 2 };
  const run = (locked: Locked[], params = base) => simulate(simInput(D, m, 30, params, locked));

  it("keeps an entered alliance and never pairs us with a team already taken", () => {
    const out = run([{ seed: 1, captain: 24, pick: 23 }]);
    expect(out.partners[23].possible).toBe(0);
    expect(out.partners[24].possible).toBe(0);
    expect(Object.keys(out.winners).every((k) => !k.includes("23") || k === "23+24")).toBe(true);
  });

  it("with us entered as a captain, ranks every free team as a pick", () => {
    const out = run([{ seed: 1, captain: 24, pick: 23 }, { seed: 2, captain: 1, pick: null }]);
    for (const p of [2, 10, 22]) expect(out.partners[p].possible).toBe(base.N);
    expect(out.partners[22].win / out.partners[22].possible).toBeGreaterThan(out.partners[2].win / out.partners[2].possible);
  });

  it("with our alliance entered, has only our partner", () => {
    const out = run([{ seed: 3, captain: 1, pick: 12 }]);
    const paired = Object.entries(out.partners).filter(([, s]) => s.possible > 0).map(([p]) => +p);
    expect(paired).toEqual([12]);
  });

  it("measures where a partner shoots and collects", () => {
    const D2 = data(teams, 1);
    D2.teams[20].matches.forEach((x) => { x.shots = { E1: x.tele }; });
    const m2 = buildModel(D2);
    expect(overlap(m2.T.get(1)!.space, m2.T.get(20)!.space)).toBe(1);
    expect(overlap(m2.T.get(1)!.space, m2.T.get(21)!.space)).toBe(0);
  });

  it("costs a partner whose auto clashes with ours, and one facing a defender", () => {
    const D2 = data(teams, 1);
    // Teams 20 and 21 score the same balls; 21's all in auto, 20's in teleop.
    for (const n of [20, 21]) D2.teams[n - 1].matches.forEach((x) => { x.auto = n === 21 ? 20 : 0; x.tele = n === 21 ? 9 : 29; });
    D2.teams[0].matches.forEach((x) => { x.auto = 10; x.tele = 20; });
    const go = (clash: number, defender = 0) => {
      const D3 = { ...D2, season: { events: 1, alliances: 100, autoClash: clash, autoMean: 0 },
        teams: D2.teams.map((t) => ({ ...t, season: { def: t.team === defender ? 30 : 0, auto: 0, n: 10 } })) };
      return simulate(simInput(D3, buildModel(D3), 30, { ...base, N: 80 }, [{ seed: 1, captain: 1, pick: null }]));
    };
    const rate = (o: ReturnType<typeof go>, p: number) => o.partners[p].win / o.partners[p].possible;
    const off = go(0), on = go(0.65);
    expect(Math.abs(rate(off, 21) - rate(off, 20))).toBeLessThan(0.1);
    expect(rate(on, 21)).toBeLessThan(rate(on, 20));
    // A defender on another alliance takes points off whoever faces it, us included.
    expect(rate(go(0, 24), 20)).toBeLessThan(rate(go(0), 20));
  });
});

describe("partners score fit", () => {
  it("keeps a straight line and the robots' spread with no real scores", () => {
    const m = buildModel(data([{ team: 1, balls: [20] }, { team: 2, balls: [30] }]));
    expect(m.fit.ceil).toBe(Infinity);
    expect(m.fit.k).toBe(2.6);
    expect(m.fit.marginSd).toBeCloseTo(2 * 2.6 * 7);
  });

  it("finds where alliance scores level off, and the real spread of margins", () => {
    // 24 teams, 12 matches of 4; alliance scores level off at a ceiling of 50 balls, with a noisy 30-point swing.
    const teams = Array.from({ length: 24 }, (_, i) => ({ team: i + 1, balls: [] as number[] }));
    const D = data(teams, 1);
    const true_ = (B: number) => 3 * 50 * (1 - Math.exp(-B / 50));
    for (let g = 0; g < 12; g++) {
      const red = [((g * 4) % 24) + 1, ((g * 4 + 1) % 24) + 1], blue = [((g * 4 + 2) % 24) + 1, ((g * 4 + 3) % 24) + 1];
      const score = (al: number[], j: number) => {
        let B = 0;
        for (const t of al) { const b = 5 + t * 2; B += b; D.teams[t - 1].matches.push(match(g + 1, b)); }
        return Math.round(true_(B) + 16 + (j ? 30 : -30) * (g % 2 ? 1 : -1));
      };
      D.schedule.push({ match: g + 1, red, blue, played: true, redScore: score(red, 0), blueScore: score(blue, 1) });
    }
    const m = buildModel(D);
    expect(m.fit.alliances).toBe(24);
    expect(m.fit.ceil).toBeLessThan(150);
    expect(m.fit.games).toBe(12);
    expect(m.fit.marginSd).toBeGreaterThan(2 * 2.6 * 7);
  });
});
