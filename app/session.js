import { createHmac, timingSafeEqual } from "node:crypto";

const { ADMIN_PASSWORD: password, SHEET_SECRET: key } = process.env;
const sign = (t) =>
  createHmac("sha256", key + password)
    .update(t)
    .digest("hex");
export const equal = (a, b) =>
  typeof a === "string" &&
  Buffer.byteLength(a) === Buffer.byteLength(b) &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b));

export const sessionSeconds = 24 * 60 * 60;
export function issueSession() {
  const exp = String(Date.now() + sessionSeconds * 1000);
  return exp + "." + sign(exp);
}

export function validSession(token) {
  if (!password || !key || !token) return false;
  const [exp, sig] = token.split(".");
  return Number(exp) > Date.now() && equal(sig, sign(exp));
}

// Domain-separated from the signed cookie. Never return the cookie itself.
export function recoverySession(token) {
  const id =
    token +
    "|" +
    process.env.SHEET_URL +
    "|" +
    (process.env.SUPABASE_URL || "");
  return {
    key: Buffer.from(sign("outbox-key:" + id), "hex").toString("base64"),
    scope: sign("outbox-id:" + id).slice(0, 24),
    expires: Number(token.split(".")[0]),
  };
}
