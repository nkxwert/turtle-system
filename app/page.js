"use client";
import { useState, useEffect } from "react";
import {
  Flag,
  Rabbit,
  Turtle,
  LogOut,
  ArrowRight,
  Check,
  Plus,
  RefreshCw,
  ChevronRight,
  LockKeyhole,
} from "lucide-react";

const teams = ["토끼팀", "거북이팀"];
const sample = {
  missions: Array.from({ length: 5 }, (_, i) => "미션 0" + (i + 1)),
  rows: [],
};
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
      미션보드
    </strong>
  );
}

export default function Page() {
  const [data, set] = useState(null),
    [demo, preview] = useState(false),
    [busy, wait] = useState(false);
  const [row, edit] = useState(blank),
    [list, show] = useState(false),
    [msg, say] = useState("");
  const [q, search] = useState(""),
    [filter, select] = useState("");
  const patch = (x) => edit({ ...row, ...x });
  function open(x) {
    edit(x);
    show(false);
    say("");
  }
  async function request(action, pin) {
    wait(true);
    say("");
    try {
      if (action === "logout") {
        set(null);
        open(blank);
        if (demo) {
          preview(false);
          return;
        }
      }
      const entry = {
        ...row,
        name: row.name.trim(),
        missions: data?.missions,
        scores: data?.missions.map((_, i) => row.scores[i] ?? null),
      };
      if (demo) {
        if (action === "save")
          set({
            ...data,
            rows: [
              ...data.rows.filter((r) => r.id !== row.id),
              { ...entry, version: row.version + 1 },
            ],
          });
      } else {
        const res = await fetch("/api/score", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action,
            pin,
            row: action === "save" ? entry : null,
          }),
        });
        const result = await res.json();
        if (!res.ok) {
          if (res.status === 401) set(null);
          if (action !== "read" || res.status !== 401) say(result.message);
          return;
        }
        if (action !== "logout") set(result);
      }
      if (action === "save") {
        open(blank);
        say("저장 완료");
      }
    } catch {
      say("연결을 확인하세요.");
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    request("read");
  }, []);
  if (!data)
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
            <button className="primary" disabled={busy}>
              로그인 <ArrowRight />
            </button>
            <small role="status">{msg}</small>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                set(sample);
                preview(true);
                open(blank);
              }}
            >
              체험하기
            </button>
          </form>
        </section>
      </main>
    );
  const { rows, missions } = data;
  return (
    <>
      <header>
        <div>
          <Logo />
          <nav>
            {["점수 입력", "점수 관리"].map((t, i) => (
              <button
                key={t}
                disabled={busy}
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
            disabled={busy}
            onClick={() => request("logout")}
          >
            <LogOut />
          </button>
        </div>
      </header>
      <main>
        {demo && <small>체험 모드 · 새로고침하면 초기화됩니다</small>}
        <div className="flex items-center justify-between my-6">
          <h1>
            {list ? "점수 관리" : row.version ? "점수 수정" : "점수 입력"}
          </h1>
          {list ? (
            <div className="flex">
              <button
                aria-label="새로고침"
                disabled={busy}
                onClick={() => request("read")}
              >
                <RefreshCw />
              </button>
              <button
                className="primary"
                onClick={() => open(blank)}
                disabled={busy}
              >
                <Plus />
                추가
              </button>
            </div>
          ) : (
            <button disabled={busy} onClick={() => open(blank)}>
              초기화
            </button>
          )}
        </div>
        {msg && <small role="status">{msg}</small>}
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
                  aria-label="팀"
                  value={filter}
                  onChange={(e) => select(e.target.value)}
                >
                  <option value="">전체</option>
                  {teams.map((t, i) => (
                    <option value={i} key={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div className="overflow-auto">
                <table>
                  <thead>
                    <tr>
                      {["학번", "이름", "팀", ...missions, "합계", ""].map(
                        (t, i) => (
                          <th key={i}>{t}</th>
                        ),
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {rows
                      .filter(
                        (r) =>
                          (filter === "" || r.team === +filter) &&
                          (r.id.includes(q) || r.name.includes(q)),
                      )
                      .map((r) => (
                        <tr key={r.id} onClick={() => !busy && open(r)}>
                          <td>{r.id}</td>
                          <td>{r.name}</td>
                          <td>{teams[r.team]}</td>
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
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
              {!rows.length && <small>등록된 점수가 없습니다</small>}
            </section>
          </>
        ) : (
          <section>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (row.team === null) return say("팀을 선택하세요.");
                request("save");
              }}
            >
              <fieldset disabled={busy} className="grid md:grid-cols-2 gap-8">
                <div className="flex flex-col gap-5">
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
                개인 합계<b>{total(row).toLocaleString()}점</b>
                <button className="primary" disabled={busy}>
                  <Check />
                  {busy ? "저장 중" : "저장"}
                </button>
              </footer>
            </form>
          </section>
        )}
      </main>
    </>
  );
}
