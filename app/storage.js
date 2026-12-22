import { createHash } from "node:crypto";
const { SHEET_URL, SHEET_SECRET, SUPABASE_URL, SUPABASE_SECRET_KEY } =
  process.env;
export const dual = !!(SUPABASE_URL && SUPABASE_SECRET_KEY);
const defaults = { mode: "apps", auto: false, sync: false, minutes: 5 };
export class Problem extends Error {
  constructor(message, status = 503) {
    super(message);
    this.status = status;
  }
}
async function post(url, body, headers = {}, timeout = 12000) {
  const r = await fetch(url, {
    method: "POST",
    cache: "no-store",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  if (!r.ok) throw Error("offline");
  return r.json();
}
function checked(result) {
  if (result.conflict)
    throw new Problem("기록이 변경됐습니다. 새로고침하세요.", 409);
  if (result.wrongSheet) throw new Problem("연결된 시트가 다릅니다.", 409);
  if (result.error) throw new Problem(result.error, 409);
  return result;
}
async function sql(p) {
  const headers = {
    apikey: SUPABASE_SECRET_KEY,
    "Content-Type": "application/json",
  };
  if (!SUPABASE_SECRET_KEY.startsWith("sb_secret_"))
    headers.Authorization = "Bearer " + SUPABASE_SECRET_KEY;
  const answer = await post(
    SUPABASE_URL.replace(/\/$/, "") + "/rest/v1/rpc/mission_rpc",
    { p },
    headers,
    p.action === "merge" ? 15000 : 3500,
  );
  return checked(answer);
}
async function gas(bridge, params = {}) {
  const result = checked(
    await post(SHEET_URL, { key: SHEET_SECRET, bridge, ...params }),
  );
  if (result.protocol !== 2)
    throw new Problem("Apps Script 새 버전을 배포하세요.", 409);
  return result;
}
const pause = (n) => new Promise((done) => setTimeout(done, n));
async function retry(call, n = 2) {
  for (let i = 0; ; i++) {
    try {
      return await call();
    } catch (e) {
      if (e instanceof Problem || i >= n) throw e;
      await pause(200 * (i + 1));
    }
  }
}
export async function sync({
  prefs,
  force = false,
  round,
  reset = false,
  scheduled = false,
} = {}) {
  const state = await sql({ action: "status" });
  if (scheduled && (state.uninitialized || !state.due))
    return { skipped: true };
  try {
    const delta = await gas("pull", { seed: !!state.uninitialized });
    if (state.uninitialized) {
      if (delta.rev)
        throw new Problem("다른 데이터베이스에 연결된 시트입니다.", 409);
      if (scheduled) return { skipped: true };
      if (
        !delta.rows.every(
          (r) =>
            /^\d{1,12}$/.test(r.id) &&
            [0, 1].includes(r.team) &&
            typeof r.name === "string" &&
            /^\p{L}/u.test(r.name) &&
            r.scores.every((s) => s === null || Number.isSafeInteger(s)) &&
            r.version > 0,
        )
      )
        throw new Problem(
          "시트의 학번, 이름, 팀, 점수와 버전을 확인하세요.",
          409,
        );
      await sql({
        action: "init",
        missions: delta.missions,
        rows: delta.rows,
        round: delta.round,
        sheetUrl: delta.sheetUrl,
      });
    }
    if (
      scheduled &&
      !state.prefs.sync &&
      !delta.events.length &&
      !state.failed
    ) {
      await sql({ action: "checked" });
      return { skipped: true };
    }
    let snapshot = await sql({
      action: "merge",
      snapshot: !!(
        force ||
        state.failed ||
        delta.events.length ||
        delta.rev !== state.rev
      ),
      events: delta.events,
      prefs,
      sheetUrl: delta.sheetUrl,
    });
    if (snapshot.conflictCount)
      throw new Problem("설정에서 충돌 기록을 확인하세요.", 409);
    const apply = async () => {
      const { rows, missions, round, rev, prefs } = snapshot;
      await gas("apply", {
        snapshot: { rows, missions, round, rev, prefs },
        cursor: delta.cursor,
        seed: delta.rows,
        force,
      });
      await sql({ action: "ack", rev });
    };
    if (
      snapshot.dirty ||
      force ||
      delta.events.length ||
      state.failed ||
      delta.rev !== snapshot.rev
    )
      await apply();
    if (reset) {
      snapshot = await sql({ action: "reset", round });
      await apply();
    }
    return snapshot;
  } catch (e) {
    await sql({ action: "failure" }).catch(() => {});
    throw e;
  }
}
async function test(enabled, call) {
  if (!enabled) return { state: "미설정" };
  const start = Date.now();
  try {
    const r = await call();
    if (!r.ok && !r.missions) throw Error();
    const ms = Date.now() - start;
    return { ms, state: ms > 2500 ? "느림" : "정상" };
  } catch {
    return { state: "연결 실패" };
  }
}
async function legacy(e) {
  const { action, row, round } = e;
  if (["configure", "sync", "resolve"].includes(action))
    throw new Problem("Supabase 환경 변수를 설정하세요.", 400);
  const d = checked(
    await post(SHEET_URL, {
      key: SHEET_SECRET,
      compact: true,
      reset: action === "reset",
      round,
      row: action === "save" ? row : null,
      remove: action === "delete" ? row : null,
    }),
  );
  if (action === "save" && !d.saved && d.rows)
    d.saved = d.rows.find((r) => r.id === row.id && r.version > row.version);
  if (action === "reset" && !d.archived)
    throw new Problem("Apps Script를 업데이트하세요.", 409);
  if (
    (action === "save" && !d.saved) ||
    (action === "delete" && !d.deleted) ||
    (!d.saved && !d.deleted && !d.rows)
  )
    throw new Problem("시트 설정을 확인하세요.");
  return { ...d, legacy: true, prefs: defaults, dual: false };
}
export async function run(e) {
  const { action } = e;
  if (action === "test") {
    const [supa, apps] = await Promise.all([
      test(dual, () => sql({ action: "ping" })),
      test(SHEET_URL, () =>
        post(SHEET_URL, { key: SHEET_SECRET, bridge: "ping" }),
      ),
    ]);
    return { supa, apps };
  }
  if (!dual) return legacy(e);
  if (
    action === "configure" ||
    action === "sync" ||
    action === "reset" ||
    action === "resolve"
  ) {
    if (
      action !== "configure" &&
      (await sql({ action: "status" })).uninitialized
    ) {
      if (action === "reset")
        return { ...(await legacy(e)), dual: true, needsInit: true };
      throw new Problem("기존 기록 가져오기를 먼저 실행하세요.", 409);
    }
    if (action === "resolve") await sql(e);
    if (
      action !== "resolve" ||
      !(await sql({ action: "status" })).conflictCount
    )
      await sync({
        prefs: e.prefs,
        force: true,
        round: e.round,
        reset: action === "reset",
      });
    const status = await sql({ action: "settings" });
    return {
      ...status,
      dual: true,
      archived: action === "reset",
      needsInit: false,
    };
  }
  const write = ["save", "delete"].includes(action);
  if (write)
    e.stamp =
      parseInt(
        createHash("sha256").update(e.op).digest("hex").slice(0, 13),
        16,
      ) || 1;
  let d;
  if (e.recover && action !== "settings") {
    // A client that has used the emergency ledger must flush it before returning.
    let online = false;
    try {
      online = !!(await sql({ action: "ping" })).ok;
    } catch {}
    if (online) {
      try {
        await sync();
      } catch (err) {
        if (write) throw err;
        // Keep conflict review and login available even if the replica is offline.
        const primary = await sql(e);
        if (primary.routeApps)
          return { ...(await gas(action, { event: e })), dual: true };
        return {
          ...primary,
          dual: true,
          syncFailed: true,
          retryRecovery: true,
        };
      }
    } else if (!write) {
      return {
        ...(await gas(action, { emergency: true, event: e })),
        dual: true,
      };
    }
  }
  try {
    d = await retry(() => sql(e), write ? 2 : 0);
  } catch (err) {
    if (err instanceof Problem) throw err;
    // A timed-out write may already have committed. Check its receipt before replay.
    try {
      d = await sql(
        write ? { action: "receipt", op: e.op } : { action: "status" },
      );
    } catch {}
    if (!d || d.missing) {
      const fallback = await gas(action, { emergency: true, event: e });
      return { ...fallback, dual: true };
    }
    if (!write) d = await sql(e);
  }
  if (d.uninitialized) {
    if (action === "settings")
      return {
        round: e.round,
        dual: true,
        needsInit: true,
        prefs: { ...defaults, mode: "supa", auto: true, sync: true },
      };
    return { ...(await legacy(e)), dual: true, needsInit: true };
  }
  if (action === "settings" && d.prefs?.mode === "apps") {
    const replica = await gas("settings", { event: e });
    return { ...d, pending: replica.pending, dual: true };
  }
  if (d.routeApps) {
    return { ...(await gas(action, { event: e })), dual: true };
  }
  return { ...d, dual: true };
}
