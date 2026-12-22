import { equal } from "../../session";
import { dual, sync } from "../../storage";
export const maxDuration = 60;
export async function POST(req) {
  const secret = process.env.SYNC_SECRET;
  if (
    !dual ||
    !secret ||
    !equal(req.headers.get("authorization"), "Bearer " + secret)
  )
    return new Response(null, { status: 403 });
  try {
    const out = await sync({ scheduled: true });
    return Response.json({ ok: true, skipped: !!out.skipped });
  } catch {
    return Response.json({ ok: false }, { status: 503 });
  }
}
