import { NextResponse, type NextRequest } from "next/server";
import { safeEqual } from "@/lib/whatsapp/signature";
import { metaEnv, processMetaEvents } from "@/server/meta/capi";

export const dynamic = "force-dynamic";

/** Scheduled worker: sends queued Meta conversion events and retries failed ones. Needs `Authorization: Bearer <CRON_SECRET>`. */
async function run(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not set" }, { status: 503 });
  const given = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!given || !safeEqual(given, secret)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!metaEnv().token) return NextResponse.json({ ok: true, configured: false, note: "META_ACCESS_TOKEN is not set; nothing was sent" });
  try {
    return NextResponse.json({ ok: true, ...(await processMetaEvents(25)) });
  } catch {
    return NextResponse.json({ ok: false, error: "failed" }, { status: 500 });
  }
}
export const POST = run;
export const GET = run;
