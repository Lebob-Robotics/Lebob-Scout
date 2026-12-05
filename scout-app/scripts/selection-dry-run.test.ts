// Dry run of alliance selection on real AUCMP data (decrypted copy outside the repo). Read-only; skipped unless DRY=1.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildModel, simInput, type PartnersData } from "../src/strategy/partners/model";
import { simulate, type Locked, type SimParams } from "../src/strategy/partners/sim";

const run = process.env.DRY === "1";
describe.skipIf(!run)("alliance selection dry run", () => {
  it("walks seeds 1 to 8", () => {
    const D = JSON.parse(readFileSync(process.env.DRY_FILE ?? "/tmp/cmp/alliances.json", "utf8")) as PartnersData;
    const m = buildModel(D);
    const P: SimParams = { cong: 3.6, dfn: 0, noisy: true, space: 0, N: 300, seed: 7 };
    const nm = (t: number) => `${t} ${m.T.get(t)?.name}`;
    const log = (...a: unknown[]) => console.log(...a);
    const check = (locks: Locked[], label: string) => {
      const t0 = performance.now();
      const out = simulate(simInput(D, m, 27, P, locks));
      const ms = Math.round(performance.now() - t0);
      const taken = new Set(locks.flatMap((l) => [l.captain, l.pick]).filter((x) => x != null));
      const ours = locks.find((l) => l.captain === D.us || l.pick === D.us);
      const rows = Object.entries(out.partners).filter(([, s]) => s.possible > 0)
        .map(([p, s]) => ({ p: +p, win: s.win / s.possible, can: s.possible / out.N })).sort((a, b) => b.win - a.win);
      const bad = rows.filter((r) => taken.has(r.p) && !(ours && (ours.captain === r.p || ours.pick === r.p)));
      const winSum = Object.values(out.winners).reduce((a, b) => a + b, 0) / out.N;
      const winners = Object.entries(out.winners).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} ${Math.round(100 * v / out.N)}%`);
      // Every entered full alliance must appear among the simulated finalists' keys or at least never be split.
      const split = Object.keys(out.finalists).filter((k) => { const ts = k.split("+").map(Number); return locks.some((l) => l.pick != null && (ts.includes(l.captain!) !== ts.includes(l.pick))); });
      log(`\n## ${label}  (${ms} ms)`);
      log(`  top: ${rows.slice(0, 5).map((r) => `${nm(r.p)} ${Math.round(100 * r.win)}% (can ${Math.round(100 * r.can)}%)`).join(" | ")}`);
      log(`  rows ${rows.length}; taken shown: ${bad.map((r) => r.p).join(",") || "none"}; split entered alliances: ${split.join(",") || "none"}; winner shares sum ${winSum.toFixed(2)}`);
      log(`  winners: ${winners.join(" | ")}`);
      return { out, rows };
    };
    // Real ranks from the snapshot; captains in rank order, each taking the strongest free robot by scouted balls.
    const byRank = [...m.T.values()].filter((t) => t.rank != null).sort((a, b) => a.rank! - b.rank!).map((t) => t.team);
    log("ranks 1-12:", byRank.slice(0, 12).map(nm).join(", "), " | us rank", m.T.get(D.us)?.rank, "| remaining quals", D.schedule.filter((s) => !s.played).length);
    let locks: Locked[] = [];
    check(locks, "before selection");
    const free = () => byRank.filter((t) => !locks.some((l) => l.captain === t || l.pick === t));
    for (let seed = 1; seed <= 8; seed++) {
      const cap = free()[0];
      if (cap == null) break;
      locks = [...locks, { seed, captain: cap, pick: null }];
      const { rows } = check(locks, `seed ${seed} captain ${nm(cap)}${cap === D.us ? " (US)" : ""}`);
      let pick: number;
      if (cap === D.us) pick = rows[0].p;
      else pick = free().filter((t) => t !== cap).sort((a, b) => m.T.get(b)!.balls - m.T.get(a)!.balls)[0];
      locks = locks.map((l) => (l.seed === seed ? { ...l, pick } : l));
      check(locks, `seed ${seed} picks ${nm(pick)}${pick === D.us ? " (US)" : ""}`);
    }
    // Edge cases
    log("\n# edge: seed 3 entered before seed 2");
    check([{ seed: 1, captain: byRank[0], pick: 23636 }, { seed: 3, captain: D.us, pick: null }], "gap at seed 2");
    log("\n# edge: we are picked by seed 1");
    check([{ seed: 1, captain: byRank[0] === D.us ? byRank[1] : byRank[0], pick: D.us }], "picked by seed 1");
    log("\n# edge: we are entered nowhere but 8 full alliances exist");
    const full = locks.filter((l) => l.captain !== D.us && l.pick !== D.us);
    check(full, `${full.length} alliances without us`);
    expect(true).toBe(true);
  }, 120_000);
});
