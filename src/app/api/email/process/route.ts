import { NextResponse, type NextRequest } from "next/server";
import { safeEqual } from "@/lib/whatsapp/signature";
import { emailConfig, processOrderEmails } from "@/server/email/order-emails";
import { createAdminClient } from "@/server/supabase-admin";

export const dynamic = "force-dynamic";

/** Scheduled job: emails the owner any order that was not emailed yet. Needs `Authorization: Bearer <CRON_SECRET>`. */
export async function POST(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not set" }, { status: 503 });
  const given = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!given || !safeEqual(given, secret)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const cfg = emailConfig();
  if (!cfg) return NextResponse.json({ ok: true, configured: false, note: "RESEND_API_KEY or ORDER_EMAIL_TO is not set; nothing was sent" });
  try {
    return NextResponse.json({ ok: true, configured: true, ...(await processOrderEmails(createAdminClient(), cfg, 6)) });
  } catch (e) {
    console.error("order emails failed", (e as Error).message);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
