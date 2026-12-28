import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createOutbox } from "../app/outbox.js";
function storage() {
  const s = Object.create({
    getItem(k) {
      return this[k] ?? null;
    },
    removeItem(k) {
      delete this[k];
    },
    setItem(k, v) {
      this[k] = v;
    },
  });
  return s;
}
Object.defineProperty(globalThis, "localStorage", {
  value: storage(),
  configurable: true,
});
Object.defineProperty(globalThis, "sessionStorage", {
  value: storage(),
  configurable: true,
});
const session = {
  key: randomBytes(32).toString("base64"),
  expires: Date.now() + 86400000,
  scope: "demo",
};
const draft = {
  op: randomUUID(),
  round: 5,
  action: "save",
  row: { id: "01", name: "예시학생" },
};
const first = await createOutbox(session);
assert(await first.keep(draft));
assert.equal(Object.keys(localStorage).length, 1);
assert(!JSON.stringify(localStorage).includes("예시학생"));
assert(!JSON.stringify(localStorage).includes(session.key));
// Simulate discarding a document: the browser releases locks and keeps
// localStorage. A live second tab must not acquire an unconfirmed write.
async function discard(tab) {
  const persisted = { ...localStorage };
  tab.finish();
  Object.assign(localStorage, persisted);
  await new Promise((done) => setImmediate(done));
}
if (navigator.locks)
  assert(!(await (await createOutbox(session)).restore(5)).draft);
await discard(first);
const different = await createOutbox({ ...session, scope: "other" });
assert(!(await different.restore(5)).draft);
const badKey = await createOutbox({
  ...session,
  key: randomBytes(32).toString("base64"),
});
assert(!(await badKey.restore(5)).draft);
const again = await createOutbox(session);
assert.deepEqual((await again.restore(5)).draft, draft);
again.finish();
assert.equal(Object.keys(localStorage).length, 0);
assert(await again.keep({ ...draft, op: randomUUID() }));
await discard(again);
assert((await (await createOutbox(session)).restore(6)).skipped);
assert.equal(Object.keys(localStorage).length, 0);
const expired = await createOutbox({ ...session, expires: Date.now() - 1000 });
await expired.keep(draft);
await discard(expired);
assert(!(await (await createOutbox(session)).restore(5)).draft);
assert.equal(Object.keys(localStorage).length, 0);
Object.defineProperty(globalThis, "localStorage", {
  get() {
    throw Error("storage unavailable");
  },
});
const restricted = await createOutbox(session);
assert.equal(await restricted.keep(draft), false);
assert.deepEqual((await restricted.restore(5)).draft, draft);
restricted.finish();
assert.equal(Object.keys(sessionStorage).length, 0);
console.log(
  "encrypted draft, login isolation, round change, expiry, tab-only recovery passed",
);
