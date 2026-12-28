import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { gas, book } from "./fake.mjs";
import { rpc, db } from "./sql.mjs";

const bridge = (bridge, params = {}) => gas({ key: "test", bridge, ...params });
const initial = bridge("pull", { seed: true });
const { round, missions, sheetUrl } = initial;
const prefs = { mode: "supa", sync: true, minutes: 5, auto: true };
const row = {
  id: "003",
  name: "학생",
  team: 0,
  scores: [12, 0, null],
  version: 0,
  missions,
};
let version = 100000;
const event = (r, action = "save") => ({
  action,
  row: r,
  op: randomUUID(),
  stamp: ++version,
  round,
});
const first = event(row);
const empty = await rpc({
  action: "init",
  round,
  missions,
  sheetUrl,
  rows: [],
});
const apply = (snapshot, cursor = 0) =>
  bridge("apply", { snapshot, cursor, force: true });
assert(apply({ ...empty, rows: [] }).ok);
const backup = (e) => bridge(e.action, { emergency: true, event: e });
assert(backup(first).saved);
assert(backup(first).saved);
assert(
  backup(event({ ...row, team: 1 })).conflict,
  "stale emergency save must not overwrite the first operator",
);
assert.equal(bridge("pull", { seed: true }).rows[0].team, 0);
const recorded = { ...row, version: first.stamp };
assert(backup(event(recorded, "delete")).deleted);
assert(
  backup(event(recorded)).conflict,
  "an old edit cannot restore a deleted row",
);
assert.equal(bridge("pull", { seed: true }).rows.length, 0);
const delta = bridge("pull");
const merge = (extra = {}) =>
  rpc({ action: "merge", sheetUrl, snapshot: true, events: [], ...extra });
const snapshot = await merge({ events: delta.events });
assert.deepEqual(snapshot.rows, []);
assert.equal(snapshot.conflictCount, 0);
assert.equal((await merge({ events: delta.events })).rev, snapshot.rev);
assert(apply(snapshot, delta.cursor).ok);
assert(apply(empty, delta.cursor).conflict);
assert(backup(event(row)).saved);
assert(apply(snapshot, delta.cursor).conflict);
assert.equal(book.getSheetByName("점수").values[1][0], "003");
console.log(
  "emergency edit, delete, duplicate replay, stale sheet writes passed",
);

const earlier = await rpc({ action: "settings" });
const changed = await merge({
  expectedPrefs: earlier.prefs,
  prefs: { ...prefs, minutes: 10 },
});
assert.equal(changed.prefs.minutes, 10);
assert(
  (
    await merge({
      expectedPrefs: earlier.prefs,
      prefs: { ...prefs, minutes: 30 },
    })
  ).stalePrefs,
);
assert.equal((await rpc({ action: "settings" })).prefs.minutes, 10);
const saved = await rpc(event(row));
const current = { ...saved.saved, missions };
const moved = await rpc(event({ ...current, team: 1 }));
assert(moved.saved);
assert((await rpc(event(current, "delete"))).conflict);
assert.deepEqual((await rpc({ action: "list" })).totals, [0, 12]);
const ack = (rev) => rpc({ action: "ack", rev });
const old = await rpc({ action: "status" });
await ack(old.rev);
await rpc(event({ ...moved.saved, missions, scores: [55, 1, 2] }));
assert((await rpc({ action: "reset", round })).conflict);
const now = await rpc({ action: "status" });
await ack(now.rev);
await ack(old.rev);
assert(!(await rpc({ action: "status" })).dirty);
const resets = await Promise.all(
  Array.from({ length: 10 }, () => rpc({ action: "reset", round })),
);
assert.equal(resets.filter((r) => r.archived).length, 1);
assert((await rpc(event(row))).conflict);
assert.deepEqual((await rpc({ action: "list" })).rows, []);
assert.equal(
  (
    await db.query(
      "select provolatile from pg_proc where oid='mission.board_snapshot(jsonb)'::regprocedure",
    )
  ).rows[0].provolatile,
  "s",
);
console.log(
  "settings race, stale team delete, unsynced reset, old ack and competing resets passed",
);
await db.close();
