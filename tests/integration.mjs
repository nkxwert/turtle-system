import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { rpc, db } from "./sql.mjs";
import { book, gas } from "./fake.mjs";
Object.assign(process.env, {
  SUPABASE_SECRET_KEY: "test",
  SUPABASE_URL: "https://local.invalid",
  SHEET_URL: "sheet",
  SHEET_SECRET: "test",
});
const { run, sync } = await import("../app/storage.js");
let outage = false,
  timeout = false,
  tries = 0,
  gasDown = false;
global.fetch = async (url, init) => {
  const body = JSON.parse(init.body);
  if (url === "sheet") {
    if (gasDown) throw Error("sheet unavailable");
    return Response.json(gas(body));
  }
  if (outage) {
    tries++;
    throw Error("database unavailable");
  }
  const answer = await rpc(body.p).catch((err) => {
    console.log(err.message);
    throw err;
  });
  if (timeout && body.p.action === "save") throw Error("response lost");
  return Response.json(answer);
};
const prefs = { mode: "supa", auto: true, sync: true, minutes: 5 };
const read = () => run({ action: "read" });
const list = () => run({ action: "list" });
const row = {
  id: "001",
  name: "테스트",
  team: 0,
  version: 0,
  scores: [10, 0, null],
  missions: (await read()).missions,
};
const save = (r, round = 0) => ({
  action: "save",
  row: r,
  op: randomUUID(),
  round,
});
await run({ action: "configure", prefs });
assert.equal((await read()).rows, undefined);
let e = save(row);
timeout = true;
const { saved, emergency } = await run(e);
assert(!emergency);
timeout = false;
assert.equal((await run(e)).saved.version, saved.version);
assert.deepEqual((await list()).totals, [10, 0]);
assert.equal(
  (await run({ action: "lookup", id: "001" })).student.name,
  row.name,
);
await assert.rejects(run(save(row)), { status: 409 });
console.log("idempotency, receipt verification, lookup, totals passed");
await sync();
assert.equal(book.getSheetByName("점수").values[1][6], 10);
outage = true;
e = save({ ...row, ...saved, team: 1, scores: [10, 2, 3] });
assert((await run(e)).emergency);
assert.equal(tries, 4);
await run(e);
assert.equal(book.getSheetByName("비상 기록").values.length, 2);
assert.deepEqual((await list()).totals, [0, 15]);
outage = false;
await sync();
assert.deepEqual((await list()).totals, [0, 15]);
console.log("failover and replay passed");
const old = (await list()).rows[0];
await run(save({ ...row, ...old, scores: [50, null, 0] }));
outage = true;
await run(save({ ...row, ...old, scores: [60, null, 0] }));
outage = false;
await assert.rejects(sync(), { status: 409 });
const issues = (await run({ action: "settings" })).issues;
assert.equal(issues.length, 1);
await run({
  action: "resolve",
  op: issues[0].event.op,
  choice: "pending",
  version: issues[0].current.version,
});
assert.deepEqual((await list()).totals, [0, 60]);
console.log("conflict resolution passed");
await run({ action: "configure", prefs: { ...prefs, mode: "apps" } });
await run({
  action: "delete",
  round: 0,
  op: randomUUID(),
  row: (await list()).rows[0],
});
await run({ action: "configure", prefs });
assert.deepEqual((await list()).rows, []);
gasDown = true;
await run(save(row));
await assert.rejects(sync());
assert((await read()).syncFailed);
gasDown = false;
await run({ action: "reset", round: 0 });
const history = book.getSheetByName("점수").values;
assert.equal(book.getSheetByName("점수 1"), undefined);
assert.equal(history[0][8], "2번");
assert.equal(history[1][8], "1번");
assert.equal(history[2][0], "001");
const archive = JSON.stringify(history.slice(1));
assert.equal((await list()).rows.length, 0);
await assert.rejects(run(save(row)), { status: 409 });
console.log(
  "manual switch, delete, sync failure, reset and stale client passed",
);
await run({ action: "configure", prefs: { ...prefs, auto: false } });
outage = true;
await assert.rejects(run({ action: "read" }), { status: 409 });
outage = false;
await run({ action: "configure", prefs });
const fresh = (await read()).round;
outage = true;
await run(save(row, fresh));
outage = false;
assert.equal((await run({ action: "list", recover: true })).rows.length, 1);
assert((await sync({ scheduled: true })).skipped);
console.log("auto-off, recovery gate, cron interval passed");
const due = () =>
  db.exec("update mission.board set checked_at=now()-interval '6 minutes'");
await run(save({ ...row, id: "002" }, fresh));
await due();
await sync({ scheduled: true });
assert.equal(book.getSheetByName("점수").values[2][0], "002");
await run({ action: "configure", prefs: { ...prefs, sync: false } });
await run(save({ ...row, id: "003" }, fresh));
await due();
assert((await sync({ scheduled: true })).skipped);
assert.equal(JSON.stringify(history.slice(3)), archive);
await run({ action: "sync" });
assert.equal(book.getSheetByName("점수").values[3][0], "003");
console.log("scheduled sync, opt-out and manual refresh passed");
assert.equal(JSON.stringify(history.slice(4)), archive);
await run({ action: "reset", round: fresh });
assert.equal(history[0][8], "3번");
assert.equal((await list()).rows.length, 0);
assert.equal(JSON.stringify(history.slice(5)), archive);
const round = (await read()).round;
const writes = await Promise.allSettled(
  Array.from({ length: 20 }, () => run(save(row, round))),
);
assert.equal(writes.filter((w) => w.status === "fulfilled").length, 1);
assert.equal(writes.filter((w) => w.reason?.status === 409).length, 19);
assert.deepEqual((await list()).totals, [10, 0]);
await sync({ force: true });
gasDown = true;
await assert.rejects(sync({ force: true }));
gasDown = false;
assert((await read()).syncFailed);
await sync({ scheduled: true });
assert.equal((await read()).syncFailed, false);
console.log("competing saves and scheduled recovery passed");
const initialPrefs = (await read()).prefs;
await run({
  action: "configure",
  expectedPrefs: initialPrefs,
  prefs: { ...initialPrefs, minutes: 10 },
});
await assert.rejects(
  run({
    action: "configure",
    expectedPrefs: initialPrefs,
    prefs: { ...initialPrefs, minutes: 30 },
  }),
  /다른 담당자가 설정/,
);
const latest = await read();
assert.equal(latest.prefs.minutes, 10);
assert.equal(latest.syncFailed, false);
console.log("stale settings rejected without scheduling a spurious sync");
const currentRound = (await read()).round;
const goodFetch = global.fetch;
let degraded = false;

global.fetch = async (url, init) => {
  const req = JSON.parse(init.body);
  if (url === "sheet") {
    if (degraded && req.bridge === "save")
      return Response.json({ protocol: 2 });
  } else if (degraded) {
    return Response.json({});
  }
  return goodFetch(url, init);
};
degraded = true;
await assert.rejects(run(save({ ...row, id: "911" }, currentRound)), {
  status: 503,
});
degraded = false;
assert(!(await list()).rows.some((r) => r.id === "911"));
console.log("missing write acknowledgement cannot be reported as saved");
const ops = Array.from({ length: 30 }, () =>
  run({ action: "reset", round: currentRound }),
);
const concurrent = await Promise.allSettled(ops);
assert.equal(concurrent.filter((x) => x.status === "fulfilled").length, 1);
assert.equal(concurrent.filter((x) => x.reason?.status === 409).length, 29);
await assert.rejects(run({ action: "reset", round: currentRound }), {
  status: 409,
});
assert.equal((await read()).syncFailed, false);
console.log("30 competing resets and stale retry leave a single healthy round");
global.fetch = goodFetch;
const restoredRound = (await read()).round;
for (let i = 0; i < 3; i++) {
  outage = true;
  const operation = save({ ...row, id: String(700 + i) }, restoredRound);
  tries = 0;
  assert((await run({ ...operation, recover: true })).emergency);
  assert.equal(tries, 1);
  assert((await run({ ...operation, recover: true })).emergency);
  outage = false;
  const restored = await run({ action: "list", recover: true });
  assert.equal(restored.rows.length, i + 1);
  assert.equal(restored.totals[0], (i + 1) * 10);
}
console.log(
  "three repeated emergency replays, one primary probe per offline write",
);
await db.close();
