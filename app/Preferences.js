import { useState, useEffect, useRef } from "react";
import {
  X,
  LogOut,
  ExternalLink,
  LoaderCircle,
  Activity,
  RefreshCw,
} from "lucide-react";
const time = (value) =>
  value
    ? new Date(value).toLocaleString("ko-KR", {
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "—";
function RoundReview({ review, request, summary, busy }) {
  const [source, choose] = useState(null);
  const section = useRef(null);
  useEffect(() => {
    section.current.scrollIntoView({ block: "start" });
  }, [review]);
  const labels = { sheet: "시트", supa: "Supabase" };
  return (
    <section className="issue" ref={section} aria-label="현재 회차 선택">
      <strong>현재 회차 선택</strong>
      <p>한쪽 기록만 사용하고 다른 쪽은 별도로 보관합니다.</p>
      {["sheet", "supa"].map((key) => {
        const { rows, missions } = review.rounds[key];
        const totals = [0, 0];
        for (const r of rows)
          totals[r.team] += r.scores.reduce((s, v) => s + Number(v), 0);
        return (
          <details key={key} className="my-3">
            <summary className="cursor-pointer">
              <b>
                {labels[key]} · {rows.length}명
              </b>
              <p>
                토끼 {totals[0]}점 · 거북이 {totals[1]}점
              </p>
            </summary>
            <p>{missions.join(" / ")}</p>
            <div className="max-h-48 overflow-auto">
              {rows.map((r) => (
                <p key={r.id}>
                  {r.id} · {summary(r)}
                </p>
              ))}
            </div>
          </details>
        );
      })}
      {review.needsUpgrade ? (
        <p>
          Supabase SQL Editor에서{" "}
          <a
            className="underline"
            href="https://github.com/nkxwert/turtle-system/blob/main/db/schema.sql"
            target="_blank"
            rel="noopener noreferrer"
          >
            최신 db/schema.sql
          </a>
          을 실행한 뒤 다시 동기화하세요.
        </p>
      ) : (
        <>
          <div className="pair">
            {Object.entries(labels).map(([key, label]) => (
              <button
                key={key}
                aria-pressed={source === key}
                onClick={() => choose(key)}
              >
                {label} 사용
              </button>
            ))}
          </div>
          <button
            className="primary"
            disabled={!source}
            onClick={() => {
              if (
                confirm(
                  labels[source] +
                    " 기록 " +
                    review.rounds[source].rows.length +
                    "명을 현재 회차로 사용할까요? " +
                    (source === "sheet"
                      ? "기존 Supabase 기록은 DB에 보관합니다."
                      : "기존 시트 기록은 아래 회차에 보관합니다."),
                )
              )
                request("sync", { approval: { token: review.token, source } });
            }}
          >
            {busy === "sync" && <LoaderCircle className="spin" />}회차 연결
          </button>
        </>
      )}
    </section>
  );
}

function ConnectionReview({ review, request, summary, busy }) {
  const [choices, select] = useState({});
  const { token, additions, conflicts, dbOnly } = review;
  const section = useRef(null);
  useEffect(() => {
    section.current.scrollIntoView({ block: "start" });
  }, [review]);
  const complete = conflicts.every(({ sheet }) => choices[sheet.id]);
  return (
    <section className="issue" ref={section} aria-label="연결 기록 확인">
      <strong>연결 기록 확인</strong>
      {dbOnly > 0 && <p>Supabase에만 있는 {dbOnly}명은 유지됩니다.</p>}
      {additions.length > 0 && (
        <details>
          <summary>시트에서 {additions.length}명 추가</summary>
          {additions.map((r) => (
            <p key={r.id}>
              {r.id} · {summary(r)}
            </p>
          ))}
        </details>
      )}
      {conflicts.length > 0 && <p>학번마다 남길 기록을 선택하세요.</p>}
      {conflicts.map(({ sheet, current }) => (
        <div key={sheet.id} className="my-3">
          <b>학번 {sheet.id}</b>
          <p>시트 · {summary(sheet)}</p>
          <p>Supabase · {summary(current)}</p>
          <div className="pair">
            {["sheet", "supa"].map((source) => (
              <button
                key={source}
                aria-pressed={choices[sheet.id] === source}
                onClick={() => select({ ...choices, [sheet.id]: source })}
              >
                {source === "sheet" ? "시트" : "Supabase"}
              </button>
            ))}
          </div>
        </div>
      ))}
      <button
        className="primary"
        disabled={!complete}
        onClick={() => {
          if (
            confirm(
              "두 저장소에 반영할까요?" +
                (conflicts.length ? " 선택하지 않은 기록은 교체됩니다." : ""),
            )
          )
            request("sync", { approval: { token, choices } });
        }}
      >
        {busy === "sync" && <LoaderCircle className="spin" />}확인 후 연결
      </button>
    </section>
  );
}

export default function Preferences({
  review,
  data,
  close,
  request,
  busy,
  msg,
  checks,
  last,
  pending,
}) {
  const dialog = useRef(null);
  const [prefs, change] = useState(data.prefs);
  useEffect(() => {
    dialog.current.showModal();
  }, []);
  useEffect(() => {
    change(data.prefs);
  }, [data.prefs]);
  const patch = (part) => change({ ...prefs, ...part });
  const line = (name, k) => (
    <div className="prefline">
      <span>{name}</span>
      <span className={checks?.[k].state === "정상" ? "good" : ""}>
        {checks?.[k].detail || checks?.[k].state || "—"}{" "}
        {checks?.[k].ms != null && checks[k].ms + " ms"}
      </span>
    </div>
  );
  const toggle = (key, title) => (
    <label className="prefline">
      {title}
      <input
        type="checkbox"
        role="switch"
        checked={prefs[key]}
        onChange={(e) => patch({ [key]: e.target.checked })}
      />
    </label>
  );
  const summary = (r) =>
    r
      ? r.name +
        " · " +
        ["토끼팀", "거북이팀"][r.team] +
        " · " +
        r.scores.map((x) => x ?? "–").join(" / ")
      : "삭제됨";
  return (
    <dialog
      ref={dialog}
      aria-label="설정"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="prefline">
        <h1>설정</h1>
        <button onClick={close} aria-label="닫기">
          <X />
        </button>
      </div>
      {msg && <small role="status">{msg}</small>}
      <fieldset disabled={!!busy}>
        {review?.rounds && (
          <RoundReview
            key={review.token}
            {...{ review, request, summary, busy }}
          />
        )}
        {review && !review.rounds && (
          <ConnectionReview
            key={review.token}
            {...{ review, request, summary, busy }}
          />
        )}
        <h2>저장소</h2>
        <div className="pair">
          {["supa", "apps"].map((key, i) => (
            <button
              key={key}
              disabled={!data.dual && i === 0}
              aria-pressed={prefs.mode === key}
              onClick={() => patch({ mode: key })}
            >
              {i ? "Apps Script" : "Supabase"}
            </button>
          ))}
        </div>
        {!data.dual && <small>Supabase 미설정</small>}
        <fieldset disabled={!data.dual}>
          {toggle("auto", "자동 장애 전환")}
          {toggle("sync", "시트 자동 동기화")}
          <label className="prefline">
            동기화 주기
            <select
              value={prefs.minutes}
              onChange={(e) => patch({ minutes: +e.target.value })}
            >
              {[1, 5, 10, 30, 60].map((n) => (
                <option key={n} value={n}>
                  {n}분
                </option>
              ))}
            </select>
          </label>
          <button
            className="primary"
            disabled={!!pending}
            onClick={() => {
              if (
                (data.needsInit || prefs.mode !== data.prefs.mode) &&
                !confirm(
                  data.needsInit
                    ? "현재 시트 기록을 Supabase로 가져와 연결할까요?"
                    : "전체 담당자의 저장소를 변경할까요?",
                )
              )
                return;
              request("configure", {
                prefs,
                expectedPrefs: data.needsInit ? undefined : data.prefs,
              });
            }}
          >
            {busy === "configure" && <LoaderCircle className="spin" />}
            {data.needsInit ? "기존 기록 가져오기" : "설정 저장"}
          </button>
        </fieldset>
        <h2>연결 상태</h2>
        {line("Supabase", "supa")}
        {line("Apps Script", "apps")}
        <button className="soft" onClick={() => request("test")}>
          {busy === "test" ? <LoaderCircle className="spin" /> : <Activity />}
          호출 테스트
        </button>
        <h2>기록</h2>
        <div className="prefline">
          이 기기 마지막 저장<span>{time(last)}</span>
        </div>
        <div className="prefline">
          마지막 동기화<span>{time(data.lastSync)}</span>
        </div>
        <div className="prefline">
          저장 대기 {pending ? 1 : 0}건
          <span>동기화 대기 {data.pending || 0}건</span>
        </div>
        {data.syncFailed && <small>동기화 실패 · 기록을 확인하세요.</small>}
        <div className="pair">
          <button
            disabled={!data.dual || data.needsInit}
            onClick={() => request("sync")}
          >
            <RefreshCw className={busy === "sync" ? "spin" : ""} />
            지금 동기화
          </button>
          {data.sheetUrl && (
            <a href={data.sheetUrl} target="_blank" rel="noopener noreferrer">
              시트 열기
              <ExternalLink />
            </a>
          )}
        </div>
        {data.issues?.map(({ event, current }) => (
          <div className="issue" key={event.op}>
            <h2>충돌 · {event.row.id}</h2>
            <p>현재 {summary(current)}</p>
            <p>
              비상{" "}
              {event.action === "delete" ? "삭제 요청" : summary(event.row)}
            </p>
            <div className="pair">
              {["current", "pending"].map((choice, i) => (
                <button
                  key={choice}
                  disabled={i === 1 && event.round !== data.round}
                  onClick={() => {
                    if (confirm("선택한 기록으로 확정할까요?"))
                      request("resolve", {
                        op: event.op,
                        choice,
                        version: current?.version || 0,
                      });
                  }}
                >
                  {i ? "비상 기록 적용" : "현재 기록 유지"}
                </button>
              ))}
            </div>
          </div>
        ))}
        <button className="exit" onClick={() => request("logout")}>
          <LogOut />
          로그아웃
        </button>
      </fieldset>
    </dialog>
  );
}
