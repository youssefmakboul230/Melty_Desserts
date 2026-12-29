import "server-only";
import { createHash } from "node:crypto";
import { after } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { orderEmail, type OrderEmailInput } from "@/lib/email/order-email";
import { createAdminClient } from "@/server/supabase-admin";

type Db = SupabaseClient;
export type EmailConfig = { apiKey: string; to: string[]; from: string; siteUrl: string };
export type EmailResult = { sent: number; retry: number };

/** Rows live in the existing `notifications` table: internal channel, one row per order (dedupe_key is unique), so an order is never emailed twice. */
export const OWNER_EMAIL_KEY = "owner_order_email";
const WINDOW_MS = 48 * 3600_000;          // older orders are not emailed, so switching this on never sends the whole history
const LEASE_MS = 5 * 60_000;              // a send that crashed is taken over after this long
const RETRY_MINUTES = [1, 5, 15, 60];     // then every hour until the order leaves the 48-hour window

/** Null until RESEND_API_KEY and ORDER_EMAIL_TO exist: nothing is sent and nothing is recorded. */
export function emailConfig(): EmailConfig | null {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const to = (process.env.ORDER_EMAIL_TO ?? "").split(",").map((x) => x.trim()).filter((x) => z.email().safeParse(x).success);
  if (!apiKey || !to.length) return null;
  return {
    apiKey, to,
    // Resend's shared sender delivers only to the address the Resend account was opened with. A verified domain removes that limit.
    from: process.env.ORDER_EMAIL_FROM?.trim() || "Melty Desserts <onboarding@resend.dev>",
    siteUrl: process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://melty-eg.com",
  };
}

type OrderRow = Record<string, unknown> & { id: string; order_items: Record<string, unknown>[] };
const num = (v: unknown) => (v == null ? null : Number(v));
const str = (v: unknown) => (v == null || v === "" ? null : String(v));

function toInput(o: OrderRow): OrderEmailInput {
  return {
    id: o.id, number: String(o.order_number), createdAt: String(o.created_at), source: String(o.source), status: String(o.status),
    paymentMethod: String(o.payment_method), paymentStatus: String(o.payment_status), name: String(o.customer_name), phone: String(o.phone), whatsapp: str(o.whatsapp_number),
    zone: str(o.delivery_zone_name), address: String(o.address_line ?? ""), addressDetails: str(o.address_details), notes: str(o.customer_notes),
    lat: num(o.delivery_lat), lng: num(o.delivery_lng), distanceKm: num(o.delivery_distance_km),
    items: (o.order_items ?? []).map((i) => ({
      name: String(i.product_name_ar || i.product_name_en), label: str(i.variant_label), sku: str(i.sku), qty: Number(i.quantity), unit: Number(i.unit_price), total: Number(i.line_total),
    })),
    subtotal: Number(o.subtotal), deliveryFee: Number(o.delivery_fee), discount: Number(o.discount), discountCode: str(o.discount_code),
    loyaltyDiscount: Number(o.loyalty_discount ?? 0), loyaltyPoints: Number(o.loyalty_points_redeemed ?? 0), total: Number(o.total),
  };
}

async function send(cfg: EmailConfig, o: OrderRow): Promise<string | null> {
  const body = JSON.stringify({ from: cfg.from, to: cfg.to, ...orderEmail(toInput(o), cfg.siteUrl) });
  // Same order and content = same key, so Resend itself drops a repeat when our first try timed out after it was accepted.
  const key = `order-${o.id}-${createHash("sha256").update(body).digest("hex").slice(0, 16)}`;
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${cfg.apiKey}`, "idempotency-key": key }, body, signal: AbortSignal.timeout(8000),
    });
    if (r.ok) return null;
    // Only the status and Resend's error name: the message can repeat addresses.
    const j = (await r.json().catch(() => null)) as { name?: unknown } | null;
    return `http_${r.status}${typeof j?.name === "string" ? `_${j.name.slice(0, 60)}` : ""}`;
  } catch {
    return "network";
  }
}

type Note = { id: string; order_id: string | null; status: string; attempts: number; next_attempt_at: string | null; claimed_at: string | null };

/** Emails the owner every recent order that has not been emailed yet, and retries failures. Safe to run from several places at once. */
export async function processOrderEmails(db: Db, cfg: EmailConfig, limit = 4, now = Date.now()): Promise<EmailResult> {
  const out: EmailResult = { sent: 0, retry: 0 };
  const since = new Date(now - WINDOW_MS).toISOString();
  const [orders, notes] = await Promise.all([
    db.from("orders").select("id").gte("created_at", since).order("created_at", { ascending: false }).limit(1000),
    db.from("notifications").select("id, order_id, status, attempts, next_attempt_at, claimed_at").eq("template_key", OWNER_EMAIL_KEY).gte("created_at", since).order("created_at", { ascending: false }).limit(1000),
  ]);
  if (orders.error || notes.error) throw new Error(`order emails: ${(orders.error ?? notes.error)!.message}`);
  const known = new Map(((notes.data ?? []) as Note[]).map((n) => [n.order_id, n]));
  const due = ((orders.data ?? []) as { id: string }[]).filter(({ id }) => {
    const n = known.get(id);
    if (!n) return true;
    if (n.status === "FAILED") return !n.next_attempt_at || Date.parse(n.next_attempt_at) <= now;
    return n.status === "SENDING" && (!n.claimed_at || Date.parse(n.claimed_at) < now - LEASE_MS);
  });
  // Orders never tried go first, oldest first, so a few failing ones cannot hold back new ones.
  due.reverse().sort((a, b) => Number(known.has(a.id)) - Number(known.has(b.id)));

  for (const { id } of due.slice(0, limit)) {
    const note = await claim(db, id, known.get(id), now);
    if (!note) continue;                                   // another run has it
    const { data: order } = await db.from("orders").select("*, order_items(*)").eq("id", id).maybeSingle();
    const error = order ? await send(cfg, order as OrderRow) : "order_not_loaded";
    if (error) {
      out.retry++;
      console.error("order email failed", error);
      const wait = RETRY_MINUTES[Math.min(note.attempts, RETRY_MINUTES.length) - 1];
      await db.from("notifications").update({ status: "FAILED", last_error: error, claimed_at: null, next_attempt_at: new Date(now + wait * 60_000).toISOString() }).eq("id", note.id);
    } else {
      out.sent++;
      await db.from("notifications").update({ status: "SENT", last_error: null, claimed_at: null, next_attempt_at: null, sent_at: new Date(now).toISOString() }).eq("id", note.id);
    }
  }
  return out;
}

/** First try: insert the row (the unique key lets one run win). Retry: update it only if nobody else counted an attempt since we read it. */
async function claim(db: Db, orderId: string, seen: Note | undefined, now: number): Promise<{ id: string; attempts: number } | null> {
  const claimed_at = new Date(now).toISOString();
  const q = seen
    ? db.from("notifications").update({ status: "SENDING", claimed_at, attempts: seen.attempts + 1 }).eq("id", seen.id).eq("attempts", seen.attempts)
    : db.from("notifications").insert({ order_id: orderId, channel: "WEBSITE", template_key: OWNER_EMAIL_KEY, locale: "ar", status: "SENDING", claimed_at, attempts: 1, dedupe_key: `${orderId}:${OWNER_EMAIL_KEY}` });
  const { data, error } = await q.select("id, attempts").maybeSingle();
  if (error && error.code !== "23505") throw new Error(`order emails: ${error.message}`);
  return data as { id: string; attempts: number } | null;
}

/** Right after an order is saved: email it without making anyone wait. The scheduled run is the safety net. */
export function kickOrderEmails(): void {
  try {
    after(async () => {
      const cfg = emailConfig();
      if (!cfg) return;
      try { await processOrderEmails(createAdminClient(), cfg, 2); } catch { /* the scheduled run retries */ }
    });
  } catch { /* outside a request */ }
}
