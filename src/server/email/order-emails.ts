import "server-only";
import { createHash } from "node:crypto";
import { after } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { orderEmail, type OrderEmailInput } from "@/lib/email/order-email";
import { processOrderNotices, type NoticeResult } from "@/server/order-notices";
import { createAdminClient } from "@/server/supabase-admin";

type Db = SupabaseClient;
export type EmailConfig = { apiKey: string; to: string[]; from: string; siteUrl: string };

/** One row per order in `notifications`, so an order is never emailed twice (see order-notices.ts). */
export const OWNER_EMAIL_KEY = "owner_order_email";
const WINDOW_MS = 48 * 3600_000;          // older orders are not emailed, so switching this on never sends the whole history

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

/** Emails the owner every recent order that has not been emailed yet, and retries failures. Safe to run from several places at once. */
export function processOrderEmails(db: Db, cfg: EmailConfig, limit = 4, now = Date.now()): Promise<NoticeResult> {
  return processOrderNotices(db, {
    key: OWNER_EMAIL_KEY, since: now - WINDOW_MS,
    deliver: async (orderId) => {
      const { data: order } = await db.from("orders").select("*, order_items(*)").eq("id", orderId).maybeSingle();
      return order ? send(cfg, order as OrderRow) : "order_not_loaded";
    },
  }, limit, now);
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
