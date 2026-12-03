// Marks one match report as not to count, by putting the word VOID at the start of its notes (the functions leave such
// a report out of every figure; taking the word out brings it back). It changes that one report, so it only runs when
// asked. Run from scout-app/ with the token loaded:
//   VOID_ID=<observation id> VOID_WHY="false start" npx vitest run scripts/void-report.test.ts --disable-console-intercept
import { createClient } from "@osdk/client";
import { $ontologyRid, MatchObservation, modifyMatchObservation } from "@lebob-scout/sdk";
import { expect, test } from "vitest";
import { toModifyParams, toObservation } from "../src/shared/api";

const id = process.env.VOID_ID;

test.skipIf(!id)("mark one report VOID", async () => {
  const token = process.env.FOUNDRY_TOKEN;
  if (!token) throw new Error("FOUNDRY_TOKEN is not set");
  const client = createClient("https://lebob.euw-3.palantirfoundry.co.uk", $ontologyRid, async () => token);
  const current = toObservation(await client(MatchObservation).fetchOne(id!));
  console.log("before:", current.teamNumber, current.matchType, current.matchNumber, current.scoutName, JSON.stringify(current.notes));
  if (/^\s*void\b/i.test(current.notes ?? "")) return console.log("already VOID");
  const notes = `VOID: ${process.env.VOID_WHY ?? "not to count"}${current.notes ? `\n${current.notes}` : ""}`;
  await client(modifyMatchObservation).applyAction(toModifyParams(current, { notes }, Date.now()));
  const after = toObservation(await client(MatchObservation).fetchOne(id!));
  console.log("after:", JSON.stringify(after.notes));
  expect(after.notes).toBe(notes);
  expect(after.taps).toEqual(current.taps);
}, 60_000);
