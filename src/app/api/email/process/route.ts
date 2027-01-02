import { NextResponse, type NextRequest } from "next/server";
import { safeEqual } from "@/lib/whatsapp/signature";
import { emailConfig, processOrderEmails } from "@/server/email/order-emails";
import { processOrderPushes } from "@/server/push/order-push";
import { createAdminClient } from "@/server/supabase-admin";

export const dynamic = "force-dynamic";

/** Scheduled job: sends the phone notification and the owner email of any order that did not get them yet. Needs `Authorization: Bearer <CRON_SECRET>`. */
export async function POST(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not set" }, { status: 503 });
  const given = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!given || !safeEqual(given, secret)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const cfg = emailConfig();
  const db = createAdminClient();
  // Limits keep one run under the 50 outgoing requests of Workers Free. One of the two failing never stops the other.
  const [push, email] = await Promise.allSettled([processOrderPushes(db, 2), cfg ? processOrderEmails(db, cfg, 5) : null]);
  for (const [name, r] of [["push", push], ["emails", email]] as const) if (r.status === "rejected") console.error(`order ${name} failed`, (r.reason as Error)?.message);
  const ok = push.status === "fulfilled" && email.status === "fulfilled";
  return NextResponse.json({
    ok, configured: Boolean(cfg), ...(email.status === "fulfilled" ? email.value : null), push: push.status === "fulfilled" ? push.value : null,
    ...(cfg ? null : { note: "RESEND_API_KEY or ORDER_EMAIL_TO is not set; no email was sent" }),
  }, { status: ok ? 200 : 500 });
}
