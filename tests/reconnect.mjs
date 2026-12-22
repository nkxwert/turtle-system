import assert from "node:assert/strict";
import { rpc, db } from "./sql.mjs";
import { book, gas } from "./fake.mjs";
Object.assign(process.env, {
  SUPABASE_SECRET_KEY: "test",
  SUPABASE_URL: "https://local.invalid",
  SHEET_URL: "sheet",
  SHEET_SECRET: "test",
});
const { run, sync } = await import("../app/storage.js");
const sheet = book.getSheetByName("점수");
for (let i = 1; i <= 4; i++)
  sheet.appendRow(["00" + i, "학생", "토끼팀", i, 0, "", i, 100 + i]);
const seed = gas({ key: "test", bridge: "pull", seed: true });
await rpc({ ...seed, action: "init" });
global.fetch = async (url, { body }) => {
  const request = JSON.parse(body);
  return Response.json(url === "sheet" ? gas(request) : await rpc(request.p));
};
const connect = (approval) => run({ action: "sync", approval });
const list = async () => (await rpc({ action: "list" })).rows;
const before = await list();
sheet.getRange(1, 9).setNote("round=1");
await assert.rejects(connect(), /회차가 다릅니다/);
sheet.getRange(1, 9).setNote("");
sheet.values[0][3] = "변경";
await assert.rejects(connect(), /미션이 다릅니다/);
sheet.values[0][3] = seed.missions[0];
sheet.values[1][7] = 777; // only a version difference
sheet.values[2][3] = 20;
sheet.values[3][2] = "거북이팀";
sheet.values[4][0] = "005";
const oldSheet = structuredClone(sheet.values);
const reviewOf = async (approval) => {
  let review;
  await assert.rejects(connect(approval), (e) => {
    review = e.review;
    return e.status === 409 && !!review;
  });
  return review;
};
const review = await reviewOf();
assert.deepEqual(
  review.conflicts.map((x) => x.sheet.id),
  ["002", "003"],
);
assert.deepEqual(
  review.additions.map((x) => x.id),
  ["005"],
);
assert.equal(review.dbOnly, 1);
const choices = { "002": "sheet", "003": "supa" };
await reviewOf({ token: review.token, choices: { "002": "supa" } });
await assert.rejects(sync({ scheduled: true }), /기록이 달라/);
assert.deepEqual(await list(), before);
assert.deepEqual(sheet.values, oldSheet);
sheet.values[2][3] = 21;
const fresh = await reviewOf({ token: review.token, choices });
assert.notEqual(fresh.token, review.token);
assert.deepEqual(await list(), before);
await connect({ token: fresh.token, choices });
const final = await list();
assert.equal(final.length, 5);
assert.equal(final[0].version, 101);
assert.equal(final[1].scores[0], 21);
assert.equal(final[2].team, 0);
assert.equal(final[3].id, "004");
assert.equal(final[4].id, "005");
assert.deepEqual(gas({ key: "test", bridge: "pull", seed: true }).rows, final);
await assert.rejects(connect({ token: fresh.token, choices }), /연결 상태/);
assert.deepEqual(await list(), final);
console.log(
  "reconnection review, stale choices, round and mission isolation passed",
);
await db.close();
