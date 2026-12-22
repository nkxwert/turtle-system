import assert from "node:assert/strict";
import { book, tabs, gas, setup } from "./fake.mjs";
const main = book.getSheetByName("점수");
const archived = book.insertSheet("점수 1");
const header = main.values[0].slice(0, 8);
const previous = ["001", "학생", "토끼팀", 8, 0, "", 8, 4];
archived.values = [header.slice(), previous.slice()];
main.values = [header.slice(), previous.slice()];
const count = tabs.length;
setup();
setup();
assert.equal(main.values.length, 4);
assert.deepEqual(
  main.values.map((r) => r[8]),
  ["2번", "2번", "1번", "1번"],
);
const history = JSON.stringify(main.values);
const request = (body) => gas({ key: "test", ...body });
const { missions, round, rows } = request({});
assert.equal(rows.length, 1);
const next = request({ round, reset: true }).round;
assert.equal(request({ round, reset: true }).conflict, true);
assert.equal(request({}).rows.length, 0);
const row = {
  id: "001",
  name: "학생",
  team: 1,
  missions,
  scores: [0, 3, 0],
  version: 0,
};
const saved = request({ round: next, row, compact: true }).saved;
assert.equal(main.values[1][8], "3번");
assert.equal(request({}).rows[0].team, 1);
assert.equal(JSON.stringify(main.values.slice(2)), history);
assert.equal(request({ round: next, remove: saved }).deleted, "001");
assert.equal(JSON.stringify(main.values.slice(1)), history);
request({ round: next, reset: true });
assert.equal(tabs.length, count);
assert.equal(main.values[0][8], "4번");
assert.equal(JSON.stringify(main.values.slice(2)), history);
assert.deepEqual(archived.values[1], previous);
assert.deepEqual(
  book
    .getSheetByName("팀 합계")
    .values.slice(1)
    .map((r) => r[4]),
  ["4번", "4번", "3번", "3번", "2번", "2번", "1번", "1번"],
);
console.log(
  "migration, repeated resets, same ID and archive separation passed",
);
