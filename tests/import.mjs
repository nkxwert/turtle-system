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
assert.equal(ok.apps.state, "정상");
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
await configure();
const result = await run({ action: "list" });
assert.deepEqual(result.totals, [10, 15]);
assert.deepEqual(
  result.rows.map((r) => r.id),
  ["002", "004"],
);
assert.deepEqual(result.rows[1].scores, [0, 15, null]);
console.log("existing records imported");
await db.close();
