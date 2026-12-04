// Read-only check on real Foundry data of the Auto paths card's routines: for every team at an event with a drawn
// auto, how its autos group into routines and what each straightened line is. Skipped in the normal test run. Run
// from scout-app/ with the token loaded:
//   set -a; . ~/.config/lebob-foundry.env; set +a; ROUTINES_CHECK=1 npx vitest run scripts/routines-check.test.ts --disable-console-intercept
// The event defaults to LBTOP10; ROUTINES_EVENT=<event code> picks another. ROUTINES_SVG=<file> also writes a picture:
// one square per team, its autos as drawn in grey (turned to the left-hand side) under its routines in yellow.
import { writeFileSync } from "node:fs";
import { createClient } from "@osdk/client";
import { $ontologyRid, Event, teamsTab } from "@lebob-scout/sdk";
import { expect, test } from "vitest";
import { asDrawn, onOurSide, routineCaption, routines, type AutoPath, type Pt } from "../src/strategy/autos";

const url = "https://lebob.euw-3.palantirfoundry.co.uk";
const code = (process.env.ROUTINES_EVENT ?? "LBTOP10").toUpperCase();
const polyline = (pts: Pt[], style: string) => `<polyline points="${pts.map((p) => p.join(",")).join(" ")}" fill="none" ${style}/>`;

test.skipIf(!process.env.ROUTINES_CHECK)(`routines for ${code}`, async () => {
  const token = process.env.FOUNDRY_TOKEN;
  if (!token) throw new Error("FOUNDRY_TOKEN is not set");
  const client = createClient(url, $ontologyRid, async () => token);
  let eventUuid: string | undefined;
  for await (const e of client(Event).where({ eventCode: { $eq: code } }).asyncIter()) eventUuid = e.eventUuid;
  if (!eventUuid) throw new Error(`No event ${code}`);
  const tab = await client(teamsTab).executeFunction({ eventUuid });
  let autos = 0, groups = 0;
  const tiles: string[] = [];
  for (const t of tab.teams) {
    const paths = (t.autoPaths ?? []) as AutoPath[];
    if (!paths.length) continue;
    const all = routines(paths);
    autos += paths.length;
    groups += all.length;
    const drawn = asDrawn(paths);
    console.log(`\n${t.teamNumber}: ${paths.length} auto${paths.length === 1 ? "" : "s"} (points drawn: ${drawn.map((a) => a.lines.flat().length).join(", ")}) -> ${all.length} routine${all.length === 1 ? "" : "s"}`);
    for (const r of all) {
      console.log(`  ${routineCaption(r, paths.length)} | ${r.line.length ? `${r.line.length} points` : "no line"} | shots ${r.shots.map((s) => `${s.square} x${s.count}`).join(", ") || "none"}`);
    }
    const x = (tiles.length % 4) * 110 + 5, y = Math.floor(tiles.length / 4) * 125 + 15;
    tiles.push([
      `<g transform="translate(${x} ${y})"><rect width="100" height="100" fill="#222"/>`,
      `<text y="-3" font-size="7" fill="#fff">${t.teamNumber}: ${paths.length} autos, ${all.length} routines</text>`,
      ...drawn.map(onOurSide).flatMap((a) => a.lines.map((l) => polyline(l, 'stroke="#999" stroke-width="0.8"'))),
      ...all.map((r) => polyline(r.line, 'stroke="#fde68a" stroke-width="1.6" stroke-linejoin="round"')),
      "</g>",
    ].join(""));
    // Every auto with a line or a shot is in exactly one routine.
    expect(all.reduce((a, r) => a + r.runs, 0)).toBe(drawn.filter((a) => a.lines.flat().length >= 2 || a.shots.length).length);
  }
  console.log(`\n${code}: ${autos} autos in ${groups} routines`);
  if (process.env.ROUTINES_SVG) {
    writeFileSync(process.env.ROUTINES_SVG, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 445 ${Math.ceil(tiles.length / 4) * 125 + 10}" style="background:#111">${tiles.join("")}</svg>`);
  }
}, 120_000);
