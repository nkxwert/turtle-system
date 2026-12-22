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
// Preserve transient-error retries without exposing provider bodies or credentials.
class ProviderError extends Error {}
const stages = {
  status: "연결 확인",
  probe: "쓰기 검사",
  save: "점수 저장",
  delete: "점수 삭제",
  reset: "전체 초기화",
  init: "기존 기록 등록",
  merge: "기록 대조",
  ack: "동기화 완료 기록",
  settings: "설정 조회",
  pull: "시트 읽기",
  apply: "시트 반영",
};
async function post(url, body, headers = {}, timeout = 12000) {
  const action = body.p?.action ?? body.bridge;
  const provider = body.p ? "Supabase" : "Apps Script";
  const step = provider + " · " + (stages[action] || "요청");
  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      cache: "no-store",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    });
  } catch (e) {
    throw new ProviderError(
      step + (e.name === "TimeoutError" ? " 시간 초과" : " 연결 실패"),
    );
  }
  if (!response.ok) {
    const code = await response
      .json()
      .then((x) => x?.code)
      .catch(() => null);
    const suggestion = body.p
      ? {
          21000: "Supabase SQL Editor에서 최신 db/schema.sql을 실행하세요.",
          23505: "중복된 학번이 있는지 확인하세요.",
          42501: "Supabase 서버 키와 SQL 실행 권한을 확인하세요.",
          PGRST202: "db/schema.sql을 실행하고 다시 시도하세요.",
          57014: "데이터베이스 처리 시간이 초과됐습니다.",
        }[code]
      : null;
    const label = /^(?:PGRST[0-9]{3}|[0-9A-Z]{5})$/.test(code)
      ? " / " + code
      : "";
    throw new ProviderError(
      step +
        " 실패 (HTTP " +
        response.status +
        label +
        ") " +
        (typeof suggestion === "string" ? suggestion : ""),
    );
  }
  try {
    return await response.json();
  } catch {
    throw new ProviderError(
      step +
        " 실패 · " +
        (body.p
          ? "API URL을 확인하세요."
          : "Apps Script의 실행 내역과 웹 앱 배포 버전을 확인하세요."),
    );
  }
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
    ["merge", "init"].includes(p.action) ? 15000 : 3500,
  );
  return checked(answer);
}
async function gas(bridge, params = {}) {
  const result = checked(
    await post(
      SHEET_URL,
      { key: SHEET_SECRET, bridge, ...params },
      {},
      ["pull", "apply"].includes(bridge) ? 20000 : 12000,
    ),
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
function validateImport(delta) {
  if (!Array.isArray(delta.rows) || delta.missions?.length !== 3)
    throw new Problem(
      "시트 읽기 실패 · 최신 Sheet.gs로 재배포하고 미션 3개를 확인하세요.",
      409,
    );
  const ids = new Set();
  for (const r of delta.rows) {
    if (ids.has(r.id))
      throw new Problem(
        "중복 학번이 있습니다. 점수 탭의 A열을 확인하세요.",
        409,
      );
    ids.add(r.id);
    if (
      !/^\d{1,12}$/.test(r.id) ||
      ![0, 1].includes(r.team) ||
      typeof r.name !== "string" ||
      !/^\p{L}/u.test(r.name) ||
      !Array.isArray(r.scores) ||
      r.scores.length !== 3 ||
      !r.scores.every((s) => s === null || Number.isSafeInteger(s)) ||
      !Number.isSafeInteger(r.version) ||
      r.version < 1
    )
      throw new Problem(
        "시트의 학번, 이름, 팀, 점수와 버전을 확인하세요.",
        409,
      );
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
    let delta = await gas("pull", { seed: !!state.uninitialized });
    if (!delta.rev && !state.uninitialized)
      delta = await gas("pull", { seed: true });
    if (!delta.rev) validateImport(delta);
    if (state.uninitialized) {
      if (delta.rev)
        throw new Problem("다른 데이터베이스에 연결된 시트입니다.", 409);
      if (scheduled) return { skipped: true };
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
      !state.syncFailed
    ) {
      await sql({ action: "checked" });
      return { skipped: true };
    }
    // A previous connection may have stopped after init, before the first sheet acknowledgement.
    if (!delta.rev) {
      const existing = await sql({
        action: "merge",
        snapshot: true,
        events: [],
        sheetUrl: delta.sheetUrl,
      });
      const byId = new Map(existing.rows.map((r) => [r.id, r]));
      if (
        existing.round !== delta.round ||
        JSON.stringify(existing.missions) !== JSON.stringify(delta.missions) ||
        delta.rows.some((r) => {
          const saved = byId.get(r.id);
          return (
            !saved ||
            saved.name !== r.name ||
            saved.team !== r.team ||
            saved.version !== r.version ||
            JSON.stringify(saved.scores) !== JSON.stringify(r.scores)
          );
        })
      )
        throw new Problem(
          "시트와 Supabase 기록이 달라 연결을 중단했습니다. 양쪽 기록을 확인하세요.",
          409,
        );
    }
    let snapshot = await sql({
      action: "merge",
      snapshot: !!(
        force ||
        state.syncFailed ||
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
      state.syncFailed ||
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
  } catch (e) {
    return {
      state: "연결 실패",
      detail:
        e instanceof ProviderError || e instanceof Problem
          ? e.message
          : undefined,
    };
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
  try {
    return await route(e);
  } catch (err) {
    if (err instanceof ProviderError) throw new Problem(err.message);
    throw err;
  }
}
async function route(e) {
  const { action } = e;
  if (action === "test") {
    const [supa, apps] = await Promise.all([
      test(dual, async () => {
        const check = await sql({ action: "probe" });
        if (!check.writeChecked)
          throw new Problem(
            "쓰기 검사 미지원 · 최신 db/schema.sql을 실행하세요.",
          );
        return check;
      }),
      test(SHEET_URL, async () => {
        if (!dual)
          return post(SHEET_URL, { key: SHEET_SECRET, bridge: "ping" });
        const delta = await gas("pull", { seed: true });
        validateImport(delta);
        return { ok: true };
      }),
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
      try {
        const fallback = await gas(action, { emergency: true, event: e });
        return { ...fallback, dual: true };
      } catch (fallbackError) {
        if (err instanceof ProviderError && err.message.includes("21000"))
          throw err;
        throw fallbackError;
      }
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
    const replica = await gas("settings", { event: e }).catch((err) => {
      if (err.message === "먼저 Supabase 연결을 완료하세요.")
        return { pending: 0 };
      throw err;
    });
    return { ...d, pending: replica.pending, dual: true };
  }
  if (d.routeApps) {
    try {
      return { ...(await gas(action, { event: e })), dual: true };
    } catch (err) {
      if (err.message !== "먼저 Supabase 연결을 완료하세요.") throw err;
      await sync({ force: true });
      return { ...(await gas(action, { event: e })), dual: true };
    }
  }
  return { ...d, dual: true };
}
