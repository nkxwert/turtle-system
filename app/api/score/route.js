import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

const {
  ADMIN_PASSWORD: password,
  SHEET_URL: url,
  SHEET_SECRET: key,
} = process.env;
const sign = (t) =>
  createHmac("sha256", key + password)
    .update(t)
    .digest("hex");
const equal = (a, b) =>
  typeof a === "string" &&
  Buffer.byteLength(a) === Buffer.byteLength(b) &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b));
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
    const { action, pin, row, round } = await req.json();
    if (action === "logout") {
      const r = NextResponse.json({});
      r.cookies.delete("admin");
      return r;
    }
    const [exp = "", sig] = (req.cookies.get("admin")?.value || "").split(".");
    if (action === "login") {
      if (!equal(pin, password)) return error(401, "비밀번호를 확인하세요.");
    } else if (!(Number(exp) > Date.now() && equal(sig, sign(exp))))
      return error(401, "다시 로그인하세요.");
    const reset = action === "reset";
    if (reset && !Number.isSafeInteger(round))
      return error(400, "Apps Script를 업데이트하고 새로고침하세요.");
    const deleting = action === "delete";
    const saving = action === "save";
    if (
      (saving || deleting) &&
      (!row ||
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
    const res = await fetch(url, {
      method: "POST",
      body: JSON.stringify({
        key,
        compact: true,
        reset,
        round,
        row: saving ? row : null,
        remove: deleting ? { id: row.id, version: row.version } : null,
      }),
      cache: "no-store",
    });
    const data = await res.json();
    if (data.conflict)
      return error(409, "시트가 변경됐습니다. 새로고침 후 다시 입력하세요.");
    if (!res.ok) throw Error();
    const headers = { "Cache-Control": "no-store" };
    if (reset && (!data.archived || data.round === round))
      return error(502, "Apps Script를 업데이트하세요.");
    if (deleting) {
      if (data.deleted !== row.id)
        return error(502, "삭제하려면 Apps Script를 업데이트하세요.");
      return NextResponse.json({ deleted: data.deleted }, { headers });
    }
    if (saving) {
      const saved = data.saved ?? data.rows?.find((r) => r.id === row.id);
      if (saved?.id !== row.id || !(saved.version > row.version)) throw Error();
      return NextResponse.json({ saved }, { headers });
    }
    if (!data.missions?.length || !Array.isArray(data.rows)) throw Error();
    const r = NextResponse.json(data, {
      headers: { "Cache-Control": "no-store" },
    });
    if (action === "login") {
      const t = String(Date.now() + 28800000);
      r.cookies.set("admin", t + "." + sign(t), {
        httpOnly: true,
        sameSite: "strict",
        secure: process.env.NODE_ENV === "production",
        maxAge: 28800,
        path: "/",
      });
    }
    return r;
  } catch {
    return error(502, "시트 연결을 확인하세요.");
  }
}
