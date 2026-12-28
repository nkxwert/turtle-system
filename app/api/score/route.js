import { run, Problem } from "../../storage";
export const maxDuration = 60;
import {
  equal,
  validSession,
  issueSession,
  recoverySession,
  sessionSeconds,
} from "../../session";
import { NextResponse } from "next/server";

const {
  ADMIN_PASSWORD: password,
  SHEET_URL: url,
  SHEET_SECRET: key,
} = process.env;
const error = (status, message) => NextResponse.json({ message }, { status });

export async function POST(req) {
  if (
    req.headers.get("content-type") !== "application/json" ||
    req.headers.get("sec-fetch-site") === "cross-site"
  )
    return error(403, "잘못된 요청");
  if (!password || !url || !key)
    return error(503, "관리자 및 시트 설정이 필요합니다.");
  try {
    const {
      action,
      pin,
      row,
      round,
      id,
      op,
      prefs,
      expectedPrefs,
      version,
      choice,
      confirmation,
      approval,
    } = await req.json();
    if (action === "logout") {
      const r = NextResponse.json({});
      r.cookies.delete("admin");
      return r;
    }
    if (action === "login") {
      if (!equal(pin, password)) return error(401, "비밀번호를 확인하세요.");
    } else if (!validSession(req.cookies.get("admin")?.value))
      return error(401, "다시 로그인하세요.");
    const reset = action === "reset";
    if (reset && confirmation !== "초기화")
      return error(400, "확인 문구를 정확히 입력하세요.");
    if (reset && !Number.isSafeInteger(round))
      return error(400, "Apps Script를 업데이트하고 새로고침하세요.");
    const deleting = action === "delete";
    const saving = action === "save";
    if (
      (saving || deleting) &&
      (!Number.isSafeInteger(round) ||
        !row ||
        typeof row.id !== "string" ||
        !/^\d{1,12}$/.test(row.id) ||
        !Number.isSafeInteger(row.version) ||
        row.version < (deleting ? 1 : 0))
    )
      return error(400, "기록을 확인하세요.");
    if (
      saving &&
      (!row ||
        !/^\d{1,12}$/.test(row.id) ||
        typeof row.id !== "string" ||
        typeof row.name !== "string" ||
        !/^[\p{L}][\p{L} .'-]{0,39}$/u.test(row.name) ||
        ![0, 1].includes(row.team) ||
        !Array.isArray(row.scores) ||
        !Array.isArray(row.missions) ||
        row.scores.length !== row.missions.length ||
        !row.scores.every(
          (s) => s === null || (Number.isInteger(s) && s >= 0 && s <= 999999),
        ))
    )
      return error(400, "입력값을 확인하세요.");
    if (
      ![
        "login",
        "read",
        "list",
        "lookup",
        "totals",
        "save",
        "delete",
        "reset",
        "settings",
        "test",
        "sync",
        "resolve",
        "configure",
      ].includes(action)
    )
      return error(400, "잘못된 요청");
    if (action === "lookup" && !/^\d{1,12}$/.test(id))
      return error(400, "학번을 확인하세요.");
    if (
      (saving || deleting || action === "resolve") &&
      !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(op)
    )
      return error(400, "요청 ID를 확인하세요.");
    if (
      action === "resolve" &&
      (!["pending", "current"].includes(choice) ||
        !Number.isSafeInteger(version))
    )
      return error(400, "기록을 확인하세요.");
    if (
      action === "configure" &&
      (!["apps", "supa"].includes(prefs?.mode) ||
        ![1, 5, 10, 30, 60].includes(prefs.minutes) ||
        typeof prefs.auto !== "boolean" ||
        typeof prefs.sync !== "boolean")
    )
      return error(400, "설정을 확인하세요.");
    const data = await run({
      action: action === "login" ? "read" : action,
      approval: action === "sync" ? approval : undefined,
      recover: req.cookies.get("recover")?.value === "1",
      id,
      round,
      op,
      version,
      choice,
      expectedPrefs: action === "configure" ? expectedPrefs : undefined,
      prefs:
        action === "configure"
          ? {
              mode: prefs.mode,
              auto: prefs.auto,
              sync: prefs.sync,
              minutes: prefs.minutes,
            }
          : undefined,
      row: saving
        ? {
            id: row.id,
            team: row.team,
            name: row.name,
            scores: row.scores,
            version: row.version,
            missions: row.missions,
          }
        : deleting
          ? { id: row.id, version: row.version }
          : undefined,
    });
    const token =
      action === "login" ? issueSession() : req.cookies.get("admin")?.value;
    if (action === "login" || action === "read")
      data.recoverySession = recoverySession(token);
    const r = NextResponse.json(data, {
      headers: { "Cache-Control": "no-store" },
    });
    if (data.emergency || data.retryRecovery)
      r.cookies.set("recover", "1", {
        httpOnly: true,
        sameSite: "strict",
        secure: process.env.NODE_ENV === "production",
        maxAge: sessionSeconds,
        path: "/",
      });
    else if (
      !["settings", "test"].includes(action) &&
      req.cookies.has("recover")
    )
      r.cookies.delete("recover");
    if (action === "login") {
      r.cookies.set("admin", token, {
        httpOnly: true,
        sameSite: "strict",
        secure: process.env.NODE_ENV === "production",
        maxAge: sessionSeconds,
        path: "/",
      });
    }
    return r;
  } catch (e) {
    if (e instanceof Problem && e.review)
      return NextResponse.json(
        { message: e.message, review: e.review },
        { status: e.status, headers: { "Cache-Control": "no-store" } },
      );
    if (e instanceof Problem) return error(e.status, e.message);
    return error(503, "저장소 연결을 확인하세요.");
  }
}
