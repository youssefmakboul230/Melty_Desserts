import "server-only";
import { normalizePhone } from "@/lib/checkout/phone";
import { ORDER_NUMBER_RE, verifyOrderToken } from "@/lib/checkout/token";
import { staffDb } from "@/server/admin-data";
import { allowAttempt } from "@/server/rate-limit";
import { createAdminClient } from "@/server/supabase-admin";

export type OrderView = {
  id: string; number: string; status: string; paymentMethod: "COD" | "INSTAPAY"; paymentStatus: string; createdAt: string; ageMinutes: number;
  name: string; phone: string; zone: string; address: string; details: string | null; notes: string | null;
  subtotal: number; deliveryFee: number; discount: number; loyaltyDiscount: number; total: number; cancelReason: string | null;
  items: { variantId: string; name: string; label: string | null; unit: number; qty: number; total: number }[];
  timeline: { status: string; at: string }[];
  proof: { status: string; rejectionReason: string | null; submittedAt: string } | null;
};
export type InstapayInfo = { link: string; accountName: string; accountHandle: string; instructions: string };

async function loadOrder(where: { number: string }, locale: string): Promise<OrderView | null> {
  const db = createAdminClient();
  const { data: o } = await db.from("orders").select("*, order_items(*), order_status_history(to_status, created_at)").eq("order_number", where.number).maybeSingle();
  if (!o) return null;
  const ar = locale === "ar";
  const { data: proofs } = await db.from("payment_proofs").select("status, rejection_reason, submitted_at").eq("order_id", o.id).order("submitted_at", { ascending: false }).limit(1);
  let cancelReason: string | null = o.cancellation_reason ?? null;
  if (!cancelReason && o.cancellation_reason_code) {
    const { data: r } = await db.from("cancellation_reasons").select("label_en, label_ar").eq("code", o.cancellation_reason_code).maybeSingle();
    cancelReason = r ? (ar ? r.label_ar : r.label_en) : null;
  }
  const p = proofs?.[0];
  return {
    id: o.id, number: o.order_number, status: o.status, paymentMethod: o.payment_method, paymentStatus: o.payment_status, createdAt: o.created_at, ageMinutes: Math.max(0, (Date.now() - Date.parse(o.created_at)) / 60_000),
    name: o.customer_name, phone: o.phone, zone: o.delivery_zone_name, address: o.address_line, details: o.address_details, notes: o.customer_notes,
    subtotal: Number(o.subtotal), deliveryFee: Number(o.delivery_fee), discount: Number(o.discount), loyaltyDiscount: Number(o.loyalty_discount), total: Number(o.total), cancelReason,
    items: (o.order_items as { variant_id: string; product_name_en: string; product_name_ar: string | null; variant_label: string | null; unit_price: number; quantity: number; line_total: number }[]).map((i) => ({
      variantId: i.variant_id, name: (ar ? i.product_name_ar : i.product_name_en) ?? i.product_name_en, label: i.variant_label, unit: Number(i.unit_price), qty: i.quantity, total: Number(i.line_total),
    })),
    timeline: (o.order_status_history as { to_status: string; created_at: string }[]).map((h) => ({ status: h.to_status, at: h.created_at })).sort((a, b) => a.at.localeCompare(b.at)),
    proof: p ? { status: p.status, rejectionReason: p.rejection_reason, submittedAt: p.submitted_at } : null,
  };
}

/** The order page is reachable only with the private link (order number + token). Anything else behaves like "not found". */
export async function getOrderByToken(number: string, token: string, locale: string): Promise<OrderView | null> {
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret || !ORDER_NUMBER_RE.test(number) || !(await verifyOrderToken(number, token, secret))) return null;
  return loadOrder({ number }, locale);
}

/** For the staff receipt: the order is looked up with the staff member's own rights first (RLS), then shaped like the customer view. */
export async function getOrderForStaff(id: string, locale: string): Promise<OrderView | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await (await staffDb()).from("orders").select("order_number").eq("id", id).maybeSingle();
  return data ? loadOrder({ number: data.order_number as string }, locale) : null;
}

/**
 * "Track my order". Order numbers are sequential, so the number alone must never reveal personal data:
 * - number only  -> status and progress only (`full: false`; the caller must not show name, phone, address or items)
 * - number + the phone used when ordering -> full details (`full: true`)
 * A wrong phone behaves exactly like an unknown order.
 */
export async function trackOrder(number: string, phone: string, locale: string): Promise<{ order: OrderView; full: boolean } | null> {
  const n = number.trim().toUpperCase();
  if (!ORDER_NUMBER_RE.test(n) || !process.env.SUPABASE_SECRET_KEY) return null;
  const view = await loadOrder({ number: n }, locale);
  if (!view) return null;
  if (!phone.trim()) return { order: view, full: false };
  if (!(await allowAttempt("track-phone", 30, 600))) return null;       // slows down guessing the phone of an order
  const p = normalizePhone(phone);
  return p && view.phone === p ? { order: view, full: true } : null;
}

export async function getInstapayInfo(locale: string): Promise<InstapayInfo | null> {
  const { data } = await createAdminClient().from("business_settings").select("value").eq("key", "instapay").maybeSingle();
  const v = (data?.value ?? {}) as Record<string, string>;
  const link = /^https?:\/\//i.test(v.link ?? "") ? v.link : "";
  const info = { link, accountName: v.account_name ?? "", accountHandle: v.account_handle ?? "", instructions: (locale === "ar" ? v.instructions_ar || v.instructions_en : v.instructions_en || v.instructions_ar) ?? "" };
  return info.link || info.accountHandle || info.accountName ? info : null;
}
