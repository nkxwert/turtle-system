import assert from "node:assert/strict";
import { rpc, db } from "./sql.mjs";
Object.assign(process.env, {
  SUPABASE_SECRET_KEY: "test",
  SUPABASE_URL: "https://local.invalid",
  SHEET_URL: "sheet",
  SHEET_SECRET: "test",
});
const { run, sync } = await import("../app/storage.js");
for (const source of ["sheet", "supa"])
  for (const sheetRound of [0, 987654321]) {
    await db.exec("begin");
    const { book, gas } = await import("./fake.mjs?" + source + sheetRound);
    const sheet = book.getSheetByName("점수");
    sheet.appendRow(["001", "학생가", "토끼팀", 8, 0, "", 8, 101]);
    const pull = () => gas({ key: "test", bridge: "pull", seed: true });
    const initial = pull();
    await rpc({ ...initial, round: 88, action: "init" });
    sheet.getRange(1, 9).setNote("round=" + sheetRound);
    sheet.values[0][3] = "체험";
    sheet.values[1] = ["001", "학생나", "거북이팀", 16, "", "", 16, 202];
    let down = false,
      old = false;
    global.fetch = async (url, { body }) => {
      const request = JSON.parse(body);
      if (down && request.bridge === "apply") throw Error();
      if (url === "sheet") return Response.json(gas(request));
      const response = await rpc(request.p);
      if (old) delete response.alignment;
      return Response.json(response);
    };
    const connect = (approval) => run({ action: "sync", approval });
    async function inspect(approval) {
      let review;
      await assert.rejects(connect(approval), (e) => {
        review = e.review;
        return !!review?.rounds;
      });
      return review;
    }
    const before = structuredClone(sheet.values);
    old = true;
    assert((await inspect()).needsUpgrade);
    old = false;
    const review = await inspect();
    assert.equal(review.needsUpgrade, false);
    assert.equal(review.rounds.supa.rows[0].name, "학생가");
    assert.equal(review.rounds.sheet.rows[0].name, "학생나");
    await assert.rejects(sync({ scheduled: true }), /회차가 다릅니다/);
    await inspect({ token: review.token, source: "invalid" });
    assert.deepEqual(sheet.values, before);
    sheet.values[1][3] = 17;
    const fresh = await inspect({ token: review.token, source });
    assert.notEqual(review.token, fresh.token);
    assert.equal((await rpc({ action: "status" })).round, 88);
    const chosen = source === "supa" ? initial : pull();
    down = true;
    await assert.rejects(connect({ token: fresh.token, source }), /시트 반영/);
    const changed = await rpc({ action: "status" });
    assert.notEqual(changed.round, 88);
    down = false;
    await connect();
    const final = await rpc({ action: "list" });
    assert.equal(final.round, changed.round);
    assert.equal(final.rev, changed.rev);
    assert.deepEqual(final.rows, chosen.rows);
    assert.deepEqual(final.missions, chosen.missions);
    assert.deepEqual(pull().rows, chosen.rows);
    assert.equal(pull().round, final.round);
    assert.equal(final.syncFailed, false);
    assert.deepEqual(
      (await db.query("select entry from mission.students where round=88"))
        .rows[0].entry,
      initial.rows[0],
    );
    assert.deepEqual(
      (
        await db.query(
          "select missions from mission.archived_rounds where round=88",
        )
      ).rows[0].missions,
      initial.missions,
    );
    if (source === "supa") assert.equal(sheet.values[3][1], "학생나");
    await assert.rejects(connect({ token: fresh.token, source }), /연결 상태/);
    await run({ action: "reset", round: final.round });
    assert.deepEqual(pull().rows, []);
    assert.equal(sheet.values[2][1], chosen.rows[0].name);
    await db.exec("rollback");
    console.log(
      "aligned " +
        source +
        " from sheet round " +
        sheetRound +
        " with interrupted apply and reset",
    );
  }
await db.close();
