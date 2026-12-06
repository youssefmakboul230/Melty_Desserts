import { NextResponse, type NextRequest } from "next/server";
import { safeEqual } from "@/lib/whatsapp/signature";
import { createAdminClient } from "@/server/supabase-admin";
import { processQueue } from "@/server/whatsapp/outbound";
import { waEnv } from "@/server/whatsapp/shared";

export const dynamic = "force-dynamic";

/** Scheduled worker: sends queued WhatsApp notifications and retries failed ones. Needs `Authorization: Bearer <CRON_SECRET>`. */
async function run(req: NextRequest) {
  const { cronSecret, config } = waEnv();
  if (!cronSecret) return NextResponse.json({ error: "CRON_SECRET is not set" }, { status: 503 });
  const given = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!given || !safeEqual(given, cronSecret)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!config) return NextResponse.json({ ok: true, configured: false, note: "WhatsApp credentials are not set yet; nothing was sent" });
  try {
    return NextResponse.json({ ok: true, configured: true, ...(await processQueue(createAdminClient(), { cfg: config }, 30)) });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message.slice(0, 200) }, { status: 500 });
  }
}
export const POST = run;
export const GET = run;
