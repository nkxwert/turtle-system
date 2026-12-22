"use client";
import { useState, useEffect } from "react";
import {
  Flag,
  ExternalLink,
  RotateCcw,
  Rabbit,
  Turtle,
  LogOut,
  ArrowRight,
  Check,
  Plus,
  RefreshCw,
  ChevronRight,
  LoaderCircle,
  Trash2,
} from "lucide-react";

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

export default function Board({ signedIn }) {
  const [data, set] = useState(null),
    [busy, wait] = useState(signedIn ? "read" : false),
    [restoring, restore] = useState(signedIn);
  const [row, edit] = useState(blank),
    [list, show] = useState(false),
    [msg, say] = useState("");
  const [q, search] = useState(""),
    [filter, select] = useState("");
  const patch = (x) => {
    say("");
    edit({ ...row, ...x });
  };
  function open(x) {
    edit(x);
    show(false);
    say("");
  }
  async function request(action, pin, target) {
    wait(action);
    say("");
    try {
      if (action === "logout") {
        restore(false);
        set(null);
        open(blank);
        search("");
        select("");
      }
      const entry = {
        ...row,
        name: row.name.trim(),
        missions: data?.missions,
        scores: data?.missions.map((_, i) => row.scores[i] ?? null),
      };
      const res = await fetch("/api/score", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          round: data?.round,
          pin,
          row: action === "save" ? entry : target,
        }),
      });
      const result = await res.json();
      if (!res.ok) {
        if (res.status === 401) {
          restore(false);
          set(null);
          open(blank);
          search("");
          select("");
        }
        if (action !== "read" || res.status !== 401) say(result.message);
        return;
      }
      if (action === "read" && restoring) {
        edit(
          (draft) =>
            result.rows.find((student) => student.id === draft.id) ?? draft,
        );
        restore(false);
      }
      const roundChanged =
        action === "read" && data && result.round !== data.round;
      if (action === "reset" || roundChanged) {
        set(result);
        edit(blank);
        search("");
        select("");
        say(roundChanged ? "새 회차로 전환 완료" : "전체 초기화 완료");
      } else if (action === "delete") {
        set({ ...data, rows: data.rows.filter((r) => r.id !== target.id) });
        if (row.id === target.id) edit(blank);
        say("삭제 완료");
      } else if (action === "save") {
        const updated = result.saved;
        set({
          ...data,
          rows: row.version
            ? data.rows.map((r) => (r.id === updated.id ? updated : r))
            : [...data.rows, updated],
        });
        open(blank);
        say("저장 완료");
      } else if (action !== "logout") set(result);
    } catch {
      say("연결을 확인하세요.");
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    if (signedIn) request("read");
  }, []);
  useEffect(() => {
    if (!msg.endsWith("완료")) return;
    const id = setTimeout(() => say(""), 1800);
    return () => clearTimeout(id);
  }, [msg]);
  function remove(r) {
    if (confirm(r.id + " " + r.name + " 학생의 모든 미션 점수를 삭제할까요?"))
      request("delete", undefined, r);
  }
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
  const visible = rows.filter(
    (r) =>
      (filter === "" || r.team === +filter) &&
      (r.id.includes(q) || r.name.includes(q)),
  );
  const trash = (r) => (
    <button
      type="button"
      className="trash"
      aria-label={r.name + " 삭제"}
      disabled={!!busy}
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
                  show(!!i);
                  say("");
                }}
              >
                {t}
              </button>
            ))}
          </nav>
          <button
            aria-label="로그아웃"
            disabled={!!busy}
            onClick={() => request("logout")}
          >
            <LogOut />
          </button>
        </div>
      </header>
      <main>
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
                disabled={!!busy}
                onClick={() => request("read")}
              >
                <RefreshCw className={busy === "read" ? "spin" : ""} />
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
            <button disabled={!!busy} onClick={() => open(blank)}>
              초기화
            </button>
          )}
        </div>
        {msg && (
          <small className="toast" role="status">
            {msg.endsWith("완료") && <Check />}
            {msg}
          </small>
        )}
        {list ? (
          <>
            <div className="grid grid-cols-2 gap-3 mb-5">
              {teams.map((t, i) => (
                <article key={t} className={"team" + i}>
                  <Team i={i} />
                  <b>
                    {rows
                      .filter((r) => r.team === i)
                      .reduce((a, r) => a + total(r), 0)
                      .toLocaleString()}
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
              <div className="cards md:hidden">
                {visible.map((r) => (
                  <div key={r.id}>
                    <button disabled={!!busy} onClick={() => open(r)}>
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
              <div className="overflow-auto hidden md:block">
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
                      <tr key={r.id} onClick={() => !busy && open(r)}>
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
                          <button aria-label={r.name + " 수정"}>
                            <ChevronRight />
                          </button>
                        </td>
                        <td>{trash(r)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!visible.length && <small>표시할 기록이 없습니다</small>}
            </section>
            <button
              className="reset-all"
              disabled={!!busy}
              onClick={() => {
                if (
                  confirm(
                    "현재 기록은 번호가 붙은 별도 시트에 보관됩니다.\n전체 학생과 팀 점수를 초기화할까요?",
                  )
                )
                  request("reset");
              }}
            >
              {busy === "reset" ? (
                <LoaderCircle className="spin" />
              ) : (
                <RotateCcw />
              )}
              전체 초기화
            </button>
          </>
        ) : (
          <section className="entry">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (restoring || busy) return;
                if (row.team === null) return say("팀을 선택하세요.");
                request("save");
              }}
            >
              <fieldset
                disabled={!!busy && !restoring}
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
                        edit(
                          rows.find((r) => r.id === id) || {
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
                      disabled={restoring}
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
                          disabled={restoring}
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
                    <button className="primary" disabled={!!busy}>
                      {busy ? (
                        <LoaderCircle className="spin" />
                      ) : msg === "저장 완료" ? (
                        <Check />
                      ) : null}
                      {busy ? "저장 중" : msg === "저장 완료" ? "완료" : "저장"}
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
