"use client";
import { useState, useEffect, useMemo, useRef } from "react";
import {
  Flag,
  ExternalLink,
  RotateCcw,
  Rabbit,
  Turtle,
  Settings,
  ArrowRight,
  Check,
  Plus,
  RefreshCw,
  ChevronRight,
  LoaderCircle,
  Trash2,
} from "lucide-react";

import Preferences from "./Preferences";
import { createOutbox } from "./outbox";
const teams = ["토끼팀", "거북이팀"];
const total = (row) => row.scores.reduce((a, b) => a + Number(b), 0);
const blank = { id: "", name: "", team: null, scores: [], version: 0 };
function Team({ i }) {
  return (
    <>
      {i === 0 ? <Rabbit /> : <Turtle />}
      {teams[i]}
    </>
  );
}
function Logo() {
  return (
    <strong>
      <i>
        <Flag fill="white" />
      </i>
    </strong>
  );
}

function ResetCheck({ title, cancel, submit }) {
  const dialog = useRef(null);
  const [word, typeWord] = useState("");
  useEffect(() => {
    dialog.current.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="reset-title"
      onCancel={cancel}
      className="reset-check"
    >
      <h1 id="reset-title">{title}</h1>
      <label>
        확인을 위해 <strong>초기화</strong>를 입력하세요.
        <input
          autoComplete="off"
          value={word}
          onChange={(e) => typeWord(e.target.value)}
        />
      </label>
      <div className="pair">
        <button onClick={cancel}>취소</button>
        <button
          disabled={word !== "초기화"}
          onClick={() => {
            if (word === "초기화") submit(word);
          }}
        >
          초기화 실행
        </button>
      </div>
    </dialog>
  );
}

export default function Board({ signedIn }) {
  const [data, set] = useState(null),
    [busy, wait] = useState(signedIn ? "read" : false),
    [restoring, restore] = useState(signedIn);
  const [row, edit] = useState(blank),
    [list, show] = useState(false),
    [msg, say] = useState("");
  const [q, search] = useState(""),
    [filter, select] = useState("");
  const [review, setReview] = useState(null);
  const [settings, panel] = useState(false),
    [checks, report] = useState(null),
    [offline, network] = useState(false);
  const [pending, queue] = useState(null),
    [last, savedAt] = useState(null);
  const [lookup, find] = useState(false);
  const active = useRef(false);
  const outbox = useRef(null);
  const retrySoon = useRef(false);
  const [tabOnly, limitToTab] = useState(false);
  const listRequest = useRef(null);
  const nextAutoList = useRef(0);
  const [listState, markList] = useState("idle");
  const loadingList = listState === "loading";
  const staleList =
    listState === "failed" || listState === "stale" || loadingList;
  const staleRows = staleList || !!data?.rowsBehind;
  const [resetEntry, confirmEntry] = useState(false);
  const [resetRound, confirmRound] = useState(null);
  const sheetOnly = data?.legacy;
  const patch = (x) => {
    say("");
    edit({ ...row, ...x });
  };
  function open(x) {
    edit(x);
    find(false);
    leaveList();
    say("");
  }
  function clear() {
    restore(false);
    confirmEntry(false);
    setReview(null);
    panel(false);
    set(null);
    open(blank);
    search("");
    select("");
    report(null);
    savedAt(null);
  }
  function finishPending() {
    retrySoon.current = false;
    outbox.current?.finish();
    queue(null);
    limitToTab(false);
  }
  async function restorePending(round) {
    const { draft, skipped } = await outbox.current.restore(round);
    if (draft) {
      retrySoon.current = true;
      queue(draft);
      if (draft.action === "save") {
        edit(draft.row);
        find(false);
      }
    } else if (skipped) say("이전 회차 대기 기록은 전송하지 않았습니다.");
  }
  async function api(body, signal) {
    const timeout = AbortSignal.timeout(58000);
    const res = await fetch("/api/score", {
      method: "POST",
      keepalive: body.action === "save" || body.action === "delete",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal:
        signal && AbortSignal.any
          ? AbortSignal.any([signal, timeout])
          : timeout,
    });
    const result = await res.json();
    if (!res.ok)
      throw Object.assign(new Error(result.message), {
        status: res.status,
        review: result.review,
      });
    return result;
  }
  // One background reader per tab. An edit always keeps the version the
  // operator saw, so an old response cannot replace their draft.
  function stopList() {
    listRequest.current?.abort();
    listRequest.current = null;
  }
  function leaveList() {
    stopList();
    nextAutoList.current = 0;
    show(false);
    markList("idle");
  }
  async function refreshList(expectedRound = data.round) {
    if (listRequest.current) return;
    const controller = new AbortController();
    listRequest.current = controller;
    show(true);
    markList("loading");
    try {
      const fresh = await api({ action: "list" }, controller.signal);
      if (controller.signal.aborted) return;
      if (!Array.isArray(fresh.rows)) throw Error();
      if (fresh.round !== expectedRound) {
        edit(blank);
        find(false);
        search("");
        select("");
        say("새 회차로 전환 완료");
      }
      set({ ...fresh, complete: true });
      markList("ready");
    } catch (err) {
      if (controller.signal.aborted) return;
      if (err.status === 401) {
        clear();
        return;
      }
      markList("failed");
    } finally {
      if (listRequest.current === controller) listRequest.current = null;
    }
  }
  async function request(action, arg, target) {
    if (active.current) return;
    if (
      action === "logout" &&
      pending &&
      !confirm(
        "이 탭에 저장 대기 중인 기록이 있습니다. 대기를 취소하고 로그아웃할까요?",
      )
    )
      return;
    if (listRequest.current) {
      stopList();
      markList("stale");
    }
    active.current = true;
    wait(action);
    say("");
    const writing = ["save", "delete"].includes(action);
    const entry = {
      ...row,
      name: row.name.trim(),
      missions: data?.missions,
      scores: data?.missions.map((_, i) => row.scores[i] ?? null),
    };
    const body =
      action === "retry"
        ? pending
        : {
            action,
            round: data?.round,
            ...(action === "login" ? { pin: arg } : arg),
            ...(writing
              ? {
                  op: crypto.randomUUID(),
                  row: action === "save" ? entry : target,
                }
              : {}),
          };
    try {
      if (
        writing &&
        data.dual &&
        !sheetOnly &&
        typeof entry.name === "string" &&
        (action === "delete" || entry.name.length > 0)
      ) {
        queue(body);
        limitToTab(!(await outbox.current.keep(body)));
      }
      const result = await api(body);
      if (action === "logout") {
        finishPending();
        outbox.current = null;
        clear();
        return;
      }
      if (action === "test") {
        report(result);
        return;
      }
      if (["sync", "resolve", "configure", "settings"].includes(action)) {
        setReview(null);
        set((prev) => ({
          ...prev,
          ...result,
          needsInit: !!result.needsInit,
          legacy: !!result.needsInit || !result.dual,
          pending: result.pending ?? 0,
          emergency: !!result.emergency,
          rows: result.rows ?? (prev.round === result.round ? prev.rows : []),
          complete:
            Array.isArray(result.rows) ||
            (prev.round === result.round && prev.complete),
        }));
        if (data.round !== result.round) {
          edit(blank);
          find(false);
        }
        if (
          list &&
          (action !== "settings" ||
            data.round !== result.round ||
            data.rev !== result.rev ||
            data.pending !== result.pending)
        ) {
          markList("stale");
        }
        if (action !== "settings") {
          say(
            action === "configure"
              ? "설정 저장 완료"
              : action === "sync"
                ? "동기화 완료"
                : "처리 완료",
          );
        }
        return;
      }
      if (writing || action === "retry") {
        if (
          body.action === "save"
            ? result.saved?.id !== body.row.id
            : result.deleted !== body.row.id
        )
          throw new Error("unconfirmed");
        finishPending();
        savedAt(Date.now());
        if (body.action === "save") {
          open(blank);
          say(result.emergency ? "비상 기록 저장 완료" : "저장 완료");
        } else {
          if (row.id === body.row.id) edit(blank);
          if (list && staleList) refreshList();
          say("삭제 완료");
        }
        set((prev) => {
          const rows = prev.rows.filter((r) => r.id !== body.row.id);
          if (result.saved) rows.push(result.saved);
          return {
            ...prev,
            rows,
            totals: null,
            emergency: !!result.emergency,
            pending: result.pending ?? prev.pending,
          };
        });
        if (action === "retry") await restorePending(data.round);
        return;
      }
      const { recoverySession, ...snapshot } = result;
      if (action === "login" || restoring) {
        outbox.current = await createOutbox(recoverySession);
      }
      if (restoring) {
        edit(
          (draft) =>
            result.rows?.find((student) => student.id === draft.id) ?? draft,
        );
        restore(false);
        if (result.legacy) find(false);
        else if (row.id) find(true);
      }
      const changed = data && result.round !== data.round;
      if (action === "reset" || changed) {
        markList("idle");
        edit(blank);
        find(false);
        search("");
        select("");
        say(action === "reset" ? "전체 초기화 완료" : "새 회차로 전환 완료");
      }
      set({
        ...snapshot,
        rows: result.rows || [],
        complete: Array.isArray(result.rows),
      });
      if (action === "login" || restoring) await restorePending(result.round);
    } catch (err) {
      if (err.status === 401) clear();
      if (action === "reset" && list && err.status !== 401) refreshList();
      if (err.status === 409 || err.status === 400) {
        if (writing || action === "retry") finishPending();
      }
      if (action === "sync" || action === "configure" || action === "resolve") {
        setReview(err.review ?? null);
        if (err.review) {
          say(err.message);
          return;
        }
        try {
          const meta = await api({ action: "settings" });
          set((prev) =>
            prev
              ? {
                  ...prev,
                  issues: meta.issues,
                  syncFailed: meta.syncFailed,
                  conflictCount: meta.conflictCount,
                }
              : prev,
          );
        } catch {}
      }
      if (
        err.status === 409 &&
        (writing || action === "retry") &&
        err.message.includes("기록이 변경")
      ) {
        say(
          "다른 담당자가 기록을 변경했습니다. 점수 관리에서 최신 기록을 확인하세요.",
        );
        if (list) refreshList();
      } else if (action !== "read" || err.status !== 401)
        say(err.status ? err.message : "연결을 확인하세요.");
    } finally {
      active.current = false;
      wait(false);
    }
  }
  useEffect(() => {
    if (signedIn) request("read");
    const check = () => {
      if (!navigator.onLine) retrySoon.current = true;
      network(!navigator.onLine);
    };
    check();
    window.addEventListener("online", check);
    window.addEventListener("offline", check);
    return () => {
      stopList();
      window.removeEventListener("online", check);
      window.removeEventListener("offline", check);
    };
  }, []);
  useEffect(() => {
    if (
      !pending ||
      !data ||
      offline ||
      busy ||
      settings ||
      pending.round !== data.round
    )
      return;
    const timer = setTimeout(
      () => {
        retrySoon.current = false;
        request("retry");
      },
      retrySoon.current ? 1500 : 12000,
    );
    return () => clearTimeout(timer);
  }, [pending, offline, busy, settings, data?.round]);
  useEffect(() => {
    if (
      !data ||
      sheetOnly ||
      list ||
      row.version ||
      resetEntry ||
      !row.id ||
      restoring ||
      busy ||
      !lookup
    )
      return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await api(
          { action: "lookup", id: row.id },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        if (result.round !== data.round) {
          request("read");
          return;
        }
        if (result.student) edit(result.student);
        set((prev) => ({ ...prev, emergency: !!result.emergency }));
        find(false);
      } catch (err) {
        if (!controller.signal.aborted) {
          if (err.status === 401) clear();
          say("조회 실패 · 학번을 다시 입력하세요.");
        }
      }
    }, 180);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [
    row.id,
    lookup,
    busy,
    list,
    restoring,
    data?.round,
    sheetOnly,
    resetEntry,
  ]);
  useEffect(() => {
    if (listState !== "failed" || !list || offline || busy || settings) return;
    const timer = setTimeout(() => {
      if (!document.hidden) refreshList();
    }, 12000);
    return () => clearTimeout(timer);
  }, [listState, list, offline, busy, settings]);
  useEffect(() => {
    if (
      staleList ||
      resetRound !== null ||
      !list ||
      !data ||
      sheetOnly ||
      settings ||
      busy ||
      offline
    )
      return;
    let stop = false,
      timer;
    async function refresh() {
      if (stop) return;
      try {
        if (!document.hidden) {
          const result = await api({ action: "totals" });
          if (stop || listRequest.current || active.current) return;
          if (result.round !== data.round) {
            // Never let someone start an edit in a round known to have closed.
            set((prev) => ({
              ...prev,
              rows: [],
              totals: null,
              complete: false,
            }));
            refreshList();
            return;
          }
          const changed =
            (result.rev != null && result.rev !== data.rev) ||
            (result.pending ?? 0) !== (data.pending ?? 0);
          if (!!result.emergency !== !!data.emergency) {
            refreshList();
            return;
          }
          // Keep polling the small totals response every five seconds. A
          // continuously changing large roster need not be exported each time.
          if (changed || data.rowsBehind) {
            if (Date.now() >= nextAutoList.current) {
              nextAutoList.current =
                Date.now() + Math.min(120000, data.rows.length * 100);
              refreshList();
              return;
            }
            set((prev) =>
              prev ? { ...prev, ...result, rowsBehind: true } : prev,
            );
          } else {
            // A quiet poll should not rerender every table row and mobile card.
            set((prev) => {
              if (!prev) return prev;
              if (
                prev.totals &&
                result.totals &&
                prev.totals[0] === result.totals[0] &&
                prev.totals[1] === result.totals[1] &&
                prev.conflictCount === result.conflictCount &&
                prev.syncFailed === result.syncFailed &&
                prev.lastSync === result.lastSync
              )
                return prev;
              return { ...prev, ...result, emergency: !!result.emergency };
            });
          }
          say((prev) => (prev === "팀 점수 갱신 실패" ? "" : prev));
        }
      } catch (e) {
        if (!stop) {
          if (e.status === 401) clear();
          else say("팀 점수 갱신 실패");
        }
      }
      if (!stop) timer = setTimeout(refresh, 5000);
    }
    timer = setTimeout(refresh, 5000);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [
    list,
    busy,
    settings,
    offline,
    sheetOnly,
    data?.round,
    data?.rev,
    data?.rowsBehind,
    data?.rows?.length,
    data?.pending,
    data?.emergency,
    resetRound,
    listState,
  ]);
  useEffect(() => {
    if (!msg.endsWith("완료")) return;
    const id = setTimeout(() => say(""), 1800);
    return () => clearTimeout(id);
  }, [msg]);
  function remove(r) {
    if (confirm(r.id + " " + r.name + " 학생의 모든 미션 점수를 삭제할까요?"))
      request("delete", undefined, r);
  }
  const visible = useMemo(() => {
    if (!list || !data?.rows) return [];
    if (filter === "" && !q) return data.rows;
    return data.rows.filter(
      (r) =>
        (filter === "" || r.team === +filter) &&
        (r.id.includes(q) || r.name.includes(q)),
    );
  }, [list, data?.rows, filter, q]);
  if (!data && !restoring)
    return (
      <main className="login">
        <section>
          <div className="scene">
            <Logo />
            <svg viewBox="0 0 340 128" aria-hidden="true">
              <circle cx="263" cy="37" r="23" fill="#ffda78" />
              <path d="M0 91Q70 56 181 89T340 67V128H0" fill="#b6d1ff" />
              <path d="M0 112Q94 120 190 85T340 100V128H0" fill="#739eff" />
              <g stroke="#142f61" strokeWidth="3" fill="white">
                <path d="M78 98Q59 74 82 60Q66 14 81 14Q90 13 97 55Q101 7 114 14Q124 16 112 59Q140 73 120 98Z" />
                <path
                  d="M165 92Q168 55 195 59Q217 59 222 81Q230 60 245 71Q260 88 239 96H166Z"
                  fill="#72dab6"
                />
                <path d="M166 92Q172 53 198 59Q219 60 223 92Z" fill="#22af86" />
                <path d="M186 91L181 76L195 68L207 77L203 92" fill="none" />
              </g>
              <path
                d="M47 102H278"
                stroke="#142f61"
                strokeWidth="3"
                strokeLinecap="round"
              />
              {[94, 115, 239].map((x) => (
                <circle key={x} cx={x} cy="78" r="3" fill="#142f61" />
              ))}
              <path
                d="M101 84l4 3 4-3"
                stroke="#142f61"
                fill="none"
                strokeWidth="2"
              />
            </svg>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              request("login", e.target.pin.value);
            }}
          >
            <label>
              관리자 비밀번호
              <input
                type="password"
                name="pin"
                placeholder="비밀번호 입력"
                required
              />
            </label>
            <button className="primary" disabled={!!busy}>
              로그인 {busy ? <LoaderCircle className="spin" /> : <ArrowRight />}
            </button>
            <small role="status">{msg}</small>
          </form>
        </section>
      </main>
    );
  const { rows, missions } = data ?? { rows: [], missions: [] };
  const trash = (r) => (
    <button
      type="button"
      className="trash"
      aria-label={r.name + " 삭제"}
      disabled={!!busy || !!pending || staleRows}
      onClick={(e) => {
        e.stopPropagation();
        remove(r);
      }}
    >
      <Trash2 />
    </button>
  );
  return (
    <>
      <header>
        <div>
          <Logo />
          <nav>
            {["점수 입력", "점수 관리"].map((t, i) => (
              <button
                key={t}
                disabled={!!busy || restoring}
                className={list === !!i ? "active" : ""}
                onClick={() => {
                  if (i) refreshList();
                  else leaveList();
                  say("");
                }}
              >
                {t}
              </button>
            ))}
          </nav>
          <button
            aria-label="설정"
            disabled={!!busy || !data}
            onClick={() => {
              panel(true);
              request("settings");
            }}
          >
            <Settings />{" "}
          </button>
        </div>
      </header>
      <main>
        {settings && data && (
          <Preferences
            {...{ data, request, busy, msg, checks, last, pending, review }}
            close={() => {
              if (!busy) {
                setReview(null);
                panel(false);
                if (list && staleList) refreshList();
                say("");
              }
            }}
          />
        )}
        {offline && <small>오프라인 · 연결을 기다리는 중</small>}
        {data?.emergency && (
          <small className="warning">
            비상 모드 · Apps Script · 마지막 동기화 기준
          </small>
        )}
        {(data?.syncFailed || data?.conflictCount > 0) && (
          <small className="warning">
            동기화 확인 필요 · 설정을 열어주세요
          </small>
        )}
        {pending && tabOnly && !busy && (
          <small className="warning">대기 중에는 이 탭을 닫지 마세요.</small>
        )}
        {pending && !busy && (
          <div className="pending">
            저장 대기 1건
            <button
              disabled={pending.round !== data?.round}
              onClick={() => request("retry")}
            >
              재시도
            </button>
            <button
              onClick={() => {
                if (confirm("저장 대기를 취소할까요?")) finishPending();
              }}
            >
              대기 취소
            </button>
          </div>
        )}
        <div className="flex items-center justify-between my-3 md:my-6">
          <h1>
            {list ? "점수 관리" : row.version ? "점수 수정" : "점수 입력"}
          </h1>
          {list ? (
            <div className="flex manage">
              {data.sheetUrl && (
                <a
                  href={data.sheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  시트 열기
                  <ExternalLink />
                </a>
              )}
              <button
                aria-label="새로고침"
                disabled={!!busy || loadingList}
                onClick={() => {
                  say("");
                  refreshList();
                }}
              >
                <RefreshCw className={loadingList ? "spin" : ""} />
              </button>
              <button
                className="primary"
                onClick={() => open(blank)}
                disabled={!!busy}
              >
                <Plus />
                추가
              </button>
            </div>
          ) : (
            <button
              disabled={!!busy || restoring || !!pending}
              onClick={() => confirmEntry(true)}
            >
              초기화
            </button>
          )}
        </div>
        {resetEntry && (
          <ResetCheck
            title="입력 내용 초기화"
            cancel={() => confirmEntry(false)}
            submit={() => {
              confirmEntry(false);
              if (!busy && !restoring && !pending) open(blank);
            }}
          />
        )}
        {msg && (
          <small className="toast" role="status">
            {msg.endsWith("완료") && <Check />}
            {msg}
          </small>
        )}
        {list ? (
          <>
            {loadingList && <small role="status">목록 갱신 중</small>}
            {!staleList && data.rowsBehind && (
              <small role="status">목록 변경됨 · 새로고침</small>
            )}
            {listState === "failed" && (
              <small className="warning" role="status">
                목록 갱신 실패 · 새로고침하세요.
              </small>
            )}
            <div className="grid grid-cols-2 gap-3 mb-5" data-stale={staleList}>
              {teams.map((t, i) => (
                <article key={t} className={"team" + i}>
                  <Team i={i} />
                  <b>
                    {!data.complete && !data.totals
                      ? "–"
                      : (
                          data.totals?.[i] ??
                          rows
                            .filter((r) => r.team === i)
                            .reduce((a, r) => a + total(r), 0)
                        ).toLocaleString()}
                    점
                  </b>
                </article>
              ))}
            </div>
            <section className="p-5">
              <div className="flex gap-3 mb-4">
                <input
                  placeholder="학번 또는 이름 검색"
                  value={q}
                  onChange={(e) => search(e.target.value)}
                />
                <select
                  className={filter === "0" ? "rabbit-label" : undefined}
                  aria-label="팀"
                  value={filter}
                  onChange={(e) => select(e.target.value)}
                >
                  <option value="">전체</option>
                  {teams.map((t, i) => (
                    <option
                      className={i === 0 ? "rabbit-label" : undefined}
                      value={i}
                      key={t}
                    >
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div className="cards md:hidden" data-stale={staleRows}>
                {visible.map((r) => (
                  <div key={r.id}>
                    <button
                      disabled={!!busy || !!pending}
                      onClick={() => open(r)}
                    >
                      <span className={"badge team" + r.team}>
                        {r.team === 0 ? (
                          <Rabbit aria-label="토끼팀" />
                        ) : (
                          <Turtle aria-label="거북이팀" />
                        )}
                      </span>
                      <span>
                        {r.name}
                        <em>{r.id}</em>
                      </span>
                      <b>{total(r)}점</b>
                      <ChevronRight />
                    </button>
                    {trash(r)}
                  </div>
                ))}
              </div>
              <div
                className="overflow-auto hidden md:block"
                data-stale={staleRows}
              >
                <table>
                  <thead>
                    <tr>
                      {["학번", "이름", "팀", ...missions, "합계", "", ""].map(
                        (t, i) => (
                          <th key={i}>{t}</th>
                        ),
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((r) => (
                      <tr
                        key={r.id}
                        onClick={() => !busy && !pending && open(r)}
                      >
                        <td>{r.id}</td>
                        <td>{r.name}</td>
                        <td
                          className={r.team === 0 ? "rabbit-label" : undefined}
                        >
                          {teams[r.team]}
                        </td>
                        {r.scores.map((s, i) => (
                          <td key={i}>{s ?? "–"}</td>
                        ))}
                        <td>
                          <b>{total(r)}</b>
                        </td>
                        <td>
                          <button
                            disabled={!!busy || !!pending}
                            aria-label={r.name + " 수정"}
                          >
                            <ChevronRight />
                          </button>
                        </td>
                        <td>{trash(r)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!staleRows && !visible.length && (
                <small>표시할 기록이 없습니다</small>
              )}
            </section>
            <button
              className="reset-all"
              disabled={
                !!busy ||
                staleRows ||
                !!pending ||
                data.emergency ||
                data.conflictCount > 0
              }
              onClick={() => {
                if (
                  confirm(
                    "현재 기록은 점수 시트의 구분선 아래에 남습니다.\n전체 학생과 팀 점수를 초기화할까요?",
                  )
                )
                  confirmRound(data.round);
              }}
            >
              {busy === "reset" ? (
                <LoaderCircle className="spin" />
              ) : (
                <RotateCcw />
              )}
              전체 초기화
            </button>
            {resetRound !== null && (
              <ResetCheck
                title="전체 초기화"
                cancel={() => confirmRound(null)}
                submit={(confirmation) => {
                  confirmRound(null);
                  if (
                    resetRound === data.round &&
                    !busy &&
                    !pending &&
                    !data.emergency &&
                    !data.conflictCount
                  )
                    request("reset", { confirmation, round: resetRound });
                }}
              />
            )}
          </>
        ) : (
          <section className="entry">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (restoring || busy || lookup || pending) return;
                if (row.team === null) return say("팀을 선택하세요.");
                request("save");
              }}
            >
              <fieldset
                disabled={(!!busy && !restoring) || !!pending}
                className="grid md:grid-cols-2 gap-8"
              >
                <div className="identity flex flex-col gap-5">
                  <label>
                    학번
                    <input
                      required
                      inputMode="numeric"
                      maxLength={12}
                      placeholder="예) 20101"
                      value={row.id}
                      onChange={(e) => {
                        const id = e.target.value.replace(/\D/g, "");
                        say("");
                        find(!!id && !sheetOnly);
                        edit(
                          (sheetOnly && rows.find((r) => r.id === id)) || {
                            ...(row.version ? blank : row),
                            id,
                          },
                        );
                      }}
                    />
                  </label>
                  <label>
                    이름
                    <input
                      required
                      maxLength={40}
                      disabled={restoring || lookup}
                      placeholder="이름 입력"
                      value={row.name}
                      onChange={(e) => patch({ name: e.target.value })}
                    />
                  </label>
                  <div>
                    팀
                    <div className="flex gap-2 mt-2">
                      {teams.map((t, i) => (
                        <button
                          key={t}
                          type="button"
                          disabled={restoring || lookup}
                          aria-pressed={row.team === i}
                          className={"choice team" + i}
                          onClick={() => patch({ team: i })}
                        >
                          <Team i={i} />
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="scores">
                  {missions.map((m, i) => (
                    <label key={i}>
                      {m}
                      <input
                        disabled={lookup}
                        type="number"
                        min="0"
                        max="999999"
                        inputMode="numeric"
                        placeholder="–"
                        value={row.scores[i] ?? ""}
                        onChange={(e) => {
                          const scores = [...row.scores];
                          scores[i] =
                            e.target.value === "" ? null : +e.target.value;
                          patch({ scores });
                        }}
                      />
                      점
                    </label>
                  ))}
                </div>
              </fieldset>
              <footer>
                {restoring ? (
                  <button
                    type="button"
                    className="primary"
                    disabled={!!busy}
                    onClick={() => request("read")}
                  >
                    {busy ? (
                      <>
                        <LoaderCircle className="spin" />
                        불러오는 중
                      </>
                    ) : (
                      "다시 시도"
                    )}
                  </button>
                ) : (
                  <>
                    개인 합계<b>{total(row).toLocaleString()}점</b>
                    <button
                      className="primary"
                      disabled={!!busy || lookup || !!pending}
                    >
                      {busy || lookup ? (
                        <LoaderCircle className="spin" />
                      ) : msg === "저장 완료" ? (
                        <Check />
                      ) : null}
                      {lookup
                        ? "조회 중"
                        : busy
                          ? "저장 중"
                          : msg === "저장 완료"
                            ? "완료"
                            : "저장"}
                    </button>
                  </>
                )}{" "}
              </footer>
            </form>
          </section>
        )}
      </main>
    </>
  );
}
