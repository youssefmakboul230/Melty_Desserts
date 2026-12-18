import "server-only";
import { after } from "next/server";
import { buildEvent, type EventBundle } from "@/lib/meta/payload";
import { createAdminClient } from "@/server/supabase-admin";

type Db = ReturnType<typeof createAdminClient>;
type Reply = { data: unknown; error: { message: string } | null };
// The new database functions are not in the generated types yet; this keeps the cast in one place.
const rpc = (db: Db, fn: string, args: Record<string, unknown>) => (db.rpc as unknown as (f: string, a: Record<string, unknown>) => PromiseLike<Reply>)(fn, args);

/** Server-only settings. The access token never leaves this file and is never logged. */
export function metaEnv() {
  const token = process.env.META_ACCESS_TOKEN?.trim();
  const pixelId = (process.env.META_PIXEL_ID ?? process.env.NEXT_PUBLIC_META_PIXEL_ID ?? "").trim();
  const v = process.env.META_API_VERSION?.trim() || "v26.0";            // v26.0 = current Graph API version (released 2026-07-29)
  const version = /^v\d{1,2}\.\d$/.test(v) ? v : "v26.0";
  const testCode = process.env.META_TEST_EVENT_CODE?.trim() || undefined;   // only set while testing in Events Manager
  return { token: token && /^\d{8,20}$/.test(pixelId) ? token : undefined, pixelId, version, testCode };
}

type Outcome = "SENT" | "RETRY" | "SKIPPED" | "WAIT";

async function send(env: ReturnType<typeof metaEnv>, body: Record<string, unknown>): Promise<{ ok: boolean; code: string }> {
  try {
    const r = await fetch(`https://graph.facebook.com/${env.version}/${env.pixelId}/events`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${env.token}` },
      body: JSON.stringify({ data: [body], ...(env.testCode ? { test_event_code: env.testCode } : {}) }),
      signal: AbortSignal.timeout(8000),
    });
    if (r.ok) return { ok: true, code: "ok" };
    // Keep only Meta's numeric error codes: never the message, which could echo request data.
    const j = (await r.json().catch(() => null)) as { error?: { code?: number; error_subcode?: number } } | null;
    return { ok: false, code: `http_${r.status}${typeof j?.error?.code === "number" ? `_c${j.error.code}` : ""}${typeof j?.error?.error_subcode === "number" ? `_s${j.error.error_subcode}` : ""}` };
  } catch {
    return { ok: false, code: "network" };
  }
}

/** Sends due events. Safe to call from anywhere, any number of times: rows are claimed in the database first. */
export async function processMetaEvents(limit = 10): Promise<{ configured: boolean; sent: number; retried: number; skipped: number }> {
  const env = metaEnv();
  const out = { configured: !!env.token, sent: 0, retried: 0, skipped: 0 };
  if (!env.token) return out;                    // nothing is claimed, so events simply wait until the credentials exist
  const db = createAdminClient();
  const claimed = await rpc(db, "claim_meta_events", { p_limit: limit });
  if (claimed.error || !Array.isArray(claimed.data)) return out;
  for (const row of claimed.data as { id: string }[]) {
    let result: Outcome = "RETRY";
    let note: string | undefined;
    try {
      const p = await rpc(db, "meta_event_payload", { p_id: row.id });
      const bundle = p.data as (EventBundle & { age_seconds: number; order: EventBundle["order"] & { status: string } }) | null;
      if (!bundle) { result = "SKIPPED"; note = "no_order"; }
      else if (bundle.order.status === "CANCELLED") { result = "SKIPPED"; note = "cancelled"; }
      else if (!bundle.ctx && bundle.age_seconds < 120) result = "WAIT";           // the order's tracking context is still being saved
      else if (!bundle.ctx || !bundle.ctx.consent) { result = "SKIPPED"; note = "no_consent"; }
      else {
        const r = await send(env, await buildEvent(bundle));
        result = r.ok ? "SENT" : "RETRY";
        note = r.ok ? undefined : r.code;
      }
    } catch {
      result = "RETRY"; note = "internal";
    }
    await rpc(db, "finish_meta_event", { p_id: row.id, p_result: result, p_error: note ?? null });
    if (result === "SENT") out.sent++; else if (result === "RETRY") out.retried++; else if (result === "SKIPPED") out.skipped++;
  }
  return out;
}

/** Right after an order is placed or paid: send without making the customer or staff wait. The scheduled run is the safety net. */
export function kickMetaEvents(): void {
  try { after(async () => { try { await processMetaEvents(5); } catch { /* the scheduled run retries */ } }); } catch { /* outside a request */ }
}

/** Remembers what Meta needs to match this visitor to this order. Never throws: tracking must not affect the order. */
export async function saveOrderTracking(orderId: string, t: { consent: boolean; fbp?: string; fbc?: string; ip?: string; ua?: string; url?: string }): Promise<void> {
  try {
    await rpc(createAdminClient(), "save_order_tracking", {
      p_order: orderId, p_consent: t.consent, p_fbp: t.consent ? t.fbp ?? null : null, p_fbc: t.consent ? t.fbc ?? null : null,
      p_ip: t.consent ? t.ip ?? null : null, p_ua: t.consent ? t.ua ?? null : null, p_url: t.consent ? t.url ?? null : null,
    });
  } catch { /* ignore */ }
}
