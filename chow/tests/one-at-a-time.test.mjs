import test from "node:test";
import assert from "node:assert/strict";
import { oneAtATime } from "../app/lib/one-at-a-time.ts";

// One run at a time (app/lib/one-at-a-time.ts): what keeps the push sender (pushPending) from running twice over the
// same notices when the cron trigger and POST /api/notices arrive together, and the app's quiet repair of a device's
// notifications (keepPush) from stacking up.

test("a call while a run is going joins it; once it settles, the next call starts afresh", async () => {
  let runs = 0, finish = () => {};
  const run = oneAtATime(async (n) => { runs++; await new Promise((r) => { finish = r; }); return `run ${runs} for ${n}`; });
  const first = run(1), second = run(2);
  assert.equal(second, first, "the same run, not a second beside it");
  assert.equal(runs, 1);
  finish();
  assert.equal(await first, "run 1 for 1");
  const third = run(3);
  assert.notEqual(third, first);
  finish();
  assert.equal(await third, "run 2 for 3");
  assert.equal(runs, 2);
});

test("a run that fails fails for everyone who joined it, and doesn't stop the next", async () => {
  let fail = true;
  const run = oneAtATime(async () => { await Promise.resolve(); if (fail) throw new Error("no"); return "yes"; });
  const [a, b] = [run(), run()];
  await assert.rejects(a, /no/);
  await assert.rejects(b, /no/);
  fail = false;
  assert.equal(await run(), "yes");
});
