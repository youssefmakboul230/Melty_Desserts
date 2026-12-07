import { NextResponse, type NextRequest } from "next/server";
import { safeEqual } from "@/lib/whatsapp/signature";
import { dailyMaintenance } from "@/server/storage-maintenance";
import { createAdminClient } from "@/server/supabase-admin";

export const dynamic = "force-dynamic";

/** Scheduled job: once a day records storage usage and applies the enabled retention rules. Needs `Authorization: Bearer <CRON_SECRET>`. */
export async function POST(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not set" }, { status: 503 });
  const given = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!given || !safeEqual(given, secret)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    return NextResponse.json({ ok: true, ...(await dailyMaintenance(createAdminClient())) });
  } catch (e) {
    console.error("maintenance failed", (e as Error).message);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
