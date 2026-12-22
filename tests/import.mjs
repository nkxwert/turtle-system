import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { rpc, db } from "./sql.mjs";
import { book, gas } from "./fake.mjs";
Object.assign(process.env, {
  SUPABASE_SECRET_KEY: "test",
  SUPABASE_URL: "https://local.invalid",
  SHEET_URL: "sheet",
  SHEET_SECRET: "test",
});
const { run } = await import("../app/storage.js");
const sheet = book.getSheetByName("점수");
sheet.appendRow(["004", "학생가", "거북이팀", 0, 15, "", 15, 1234]);
sheet.appendRow(["002", "학생나", "토끼팀", 8, "", 2, 10, 5678]);
let fail = null;
global.fetch = async (url, { body }) => {
  const request = JSON.parse(body);
  if (fail) return fail(request);
  if (url === "sheet") return Response.json(gas(request));
  return Response.json(await rpc(request.p));
};
const configure = () =>
  run({
    action: "configure",
    prefs: { mode: "supa", sync: true, auto: true, minutes: 5 },
  });
const ok = await run({ action: "test" });
assert.equal(ok.supa.state, "정상");
assert.equal(ok.apps.state, "정상");
fail = (body) =>
  body.bridge ? Response.json(gas(body)) : Response.json({ ok: true });
assert.match((await run({ action: "test" })).supa.detail, /schema.sql/);
fail = null;
sheet.appendRow([...sheet.values[1]]);
assert.match((await run({ action: "test" })).apps.detail, /중복 학번/);
await assert.rejects(configure(), /중복 학번/);
assert((await rpc({ action: "status" })).uninitialized);
sheet.values.pop();
fail = () =>
  Response.json({ code: "42501", message: "private-data" }, { status: 403 });
await assert.rejects(
  configure(),
  (err) =>
    err.message.includes("42501") && !err.message.includes("private-data"),
);
fail = (body) =>
  body.bridge
    ? new Response("<html>private-data</html>")
    : Response.json({ uninitialized: true });
await assert.rejects(
  configure(),
  (err) =>
    err.message.includes("시트 읽기") && !err.message.includes("private-data"),
);
fail = null;
const original = global.fetch;
global.fetch = async (url, init) =>
  JSON.parse(init.body).p?.action === "merge"
    ? Response.json({ code: "21000" }, { status: 400 })
    : original(url, init);
await assert.rejects(configure(), /기록 대조.*21000.*schema.sql/);
global.fetch = original;
sheet.values[1][1] = "변경";
await assert.rejects(configure(), /기록이 달라/);
assert.equal(sheet.values[1][1], "변경");
sheet.values[1][1] = "학생가";
sheet.values[1][7] = 5555;
await configure();
assert.equal(sheet.values.find((r) => r[0] === "004")[7], 1234);
const schema = readFileSync("db/schema.sql", "utf8");
for (const m of schema.matchAll(
  /\b(?:update\s+board\s+set|delete\s+from\s+\w+)[^;]+;/gi,
))
  assert.match(m[0], /\bwhere\b/i);
const snapshot = async () =>
  (
    await db.query(
      "select to_jsonb(b) board, (select jsonb_agg(entry order by id) from mission.students) students,(select count(*) from mission.receipts) receipts from mission.board b",
    )
  ).rows;
const before = await snapshot();
await db.exec(schema);
await db.exec("set role service_role");
assert.equal((await rpc({ action: "probe" })).writeChecked, true);
await db.exec("reset role");
assert.deepEqual(await snapshot(), before);
for (const role of ["anon", "authenticated"]) {
  await db.exec("set role " + role);
  await assert.rejects(rpc({ action: "list" }), /permission denied/);
  await db.exec("reset role");
}
console.log("21000 recovery, migration, write rollback and permissions passed");
const result = await run({ action: "list" });
assert.deepEqual(result.totals, [10, 15]);
assert.deepEqual(
  result.rows.map((r) => r.id),
  ["002", "004"],
);
assert.deepEqual(result.rows[1].scores, [0, 15, null]);
console.log("existing records imported");
await db.close();
