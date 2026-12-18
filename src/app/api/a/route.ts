import { NextResponse, type NextRequest } from "next/server";
import { allowIngest, isBot, parseBatch } from "@/lib/tracking/ingest";
import { createAdminClient } from "@/server/supabase-admin";

export const dynamic = "force-dynamic";
const done = () => new NextResponse(null, { status: 204 });

/** Collects first-party analytics events. Anyone can call it, so it validates everything, drops bots and rate-limits. Failures are silent: analytics must never affect the store. */
export async function POST(req: NextRequest) {
  try {
    const ua = req.headers.get("user-agent");
    if (isBot(ua)) return done();
    const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "?";
    if (!allowIngest(ip)) return new NextResponse(null, { status: 429 });
    const b = parseBatch(await req.text());
    if (!b) return new NextResponse(null, { status: 400 });
    const country = req.headers.get("cf-ipcountry");
    const cc = country && /^[A-Za-z]{2}$/.test(country) && country.toUpperCase() !== "XX" && country.toUpperCase() !== "T1" ? country.toUpperCase() : null;
    const db = createAdminClient();
    if (b.events.length) {
      const rows = b.events.map((e) => ({
        event_id: e.id, visitor_id: b.v, session_id: b.s, event: e.e, path: e.p, product: e.product, item_id: e.item, order_number: e.order,
        source: b.a.source, medium: b.a.medium, campaign: b.a.campaign, referrer_host: b.a.ref,
        first_source: b.a.fs, first_medium: b.a.fm, first_campaign: b.a.fc, device: b.d, country: cc, lang: b.l,
      }));
      await db.from("site_events").upsert(rows, { onConflict: "event_id", ignoreDuplicates: true });
    }
    const path = b.ping ?? b.events.at(-1)?.p ?? null;
    if (path) await (db.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<unknown>)("site_live_touch", { p_session: b.s, p_visitor: b.v, p_path: path, p_device: b.d, p_country: cc });
    return done();
  } catch {
    return done();
  }
}
