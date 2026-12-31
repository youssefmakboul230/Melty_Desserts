import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cairoDayStart, PAGE_SIZE, type OrderFilters } from "@/lib/admin/order-filters";
import { createClient } from "@/lib/supabase/server";

/** The signed-in staff member's own client: Row Level Security decides what comes back. */
export async function staffDb(): Promise<SupabaseClient> {
  return (await createClient()) as unknown as SupabaseClient;
}

export type OrderRow = { id: string; order_number: string; customer_name: string; phone: string; status: string; payment_method: string; payment_status: string; source: string; total: number; created_at: string };
const LIST_COLS = "id, order_number, customer_name, phone, status, payment_method, payment_status, source, total, created_at";

// The Supabase query-builder type is too deep for generics here; the filter values are whitelisted in parseFilters.
/* eslint-disable @typescript-eslint/no-explicit-any */
function applyFilters(qb: any, f: OrderFilters): any {
  let q = qb;
  if (f.status) q = q.eq("status", f.status);
  if (f.method) q = q.eq("payment_method", f.method);
  if (f.pay) q = q.eq("payment_status", f.pay);
  if (f.source) q = q.eq("source", f.source);
  if (f.from) q = q.gte("created_at", cairoDayStart(f.from));
  if (f.to) q = q.lt("created_at", cairoDayStart(f.to, 1));
  if (f.q) q = q.or(`order_number.ilike.%${f.q}%,customer_name.ilike.%${f.q}%,phone.ilike.%${f.q}%`);
  return q;
}

/* eslint-enable @typescript-eslint/no-explicit-any */

export async function listOrders(f: OrderFilters): Promise<{ rows: OrderRow[]; total: number }> {
  const db = await staffDb();
  const from = (f.page - 1) * PAGE_SIZE;
  const { data, count } = await applyFilters(db.from("orders").select(LIST_COLS, { count: "exact" }), f)
    .order("created_at", { ascending: false }).range(from, from + PAGE_SIZE - 1);
  return { rows: ((data ?? []) as Record<string, unknown>[]).map((r) => ({ ...r, total: Number(r.total) })) as OrderRow[], total: count ?? 0 };
}

/** Newest orders for the A4 receipt sheets, returned oldest first. Null when the read failed (never shown as "no orders"). */
export const SHEET_ORDERS_MAX = 200;
const SHEET_ACTIVE = ["CONFIRMED", "PREPARING", "READY_FOR_DELIVERY", "OUT_FOR_DELIVERY"];
export async function listSheetOrders() {
  const db = await staffDb();
  const since = new Date(Date.now() - 14 * 86_400_000).toISOString();   // delivered ones: only for printing a recent sheet again
  const { data, error } = await db.from("orders")
    .select("id, order_number, status, created_at, customer_name, phone, delivery_zone_name, address_line, address_details, payment_method, payment_status, subtotal, delivery_fee, discount, loyalty_discount, total, order_items(product_name_en, product_name_ar, variant_label, unit_price, quantity, line_total), order_item_changes(created_at)")
    .or(`status.in.(${SHEET_ACTIVE.join(",")}),and(status.eq.DELIVERED,created_at.gte.${since})`)
    .order("created_at", { ascending: false }).limit(SHEET_ORDERS_MAX);
  if (error) return null;
  return (data ?? []).map(({ order_item_changes: changes, ...o }) => ({ ...o, editedAt: changes.map((c) => c.created_at as string).sort().at(-1) ?? null, active: SHEET_ACTIVE.includes(o.status as string) })).reverse();
}

/** Up to 5000 rows for CSV export (same filters, same RLS). */
export async function exportOrders(f: OrderFilters) {
  const db = await staffDb();
  const { data } = await applyFilters(db.from("orders").select(`${LIST_COLS}, delivery_zone_name, address_line, subtotal, delivery_fee, discount, loyalty_discount`), f)
    .order("created_at", { ascending: false }).limit(5000);
  return data ?? [];
}

// Rows come straight from the database as loosely-typed records (the admin client is untyped).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rec = Record<string, any>;
export type OrderDetail = {
  order: Rec; items: Rec[]; history: { to_status: string; from_status: string | null; created_at: string; changed_by: string | null; reason: string | null }[];
  notes: { id: string; note: string; created_at: string; created_by: string | null }[]; proofs: Rec[]; payments: Rec[];
  adjustments: Rec[]; itemChanges: Rec[]; reasons: { code: string; label_en: string; label_ar: string }[]; people: Record<string, string>;
};

export async function getOrderDetail(id: string): Promise<OrderDetail | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const db = await staffDb();
  const { data: order } = await db.from("orders").select("*").eq("id", id).maybeSingle();
  if (!order) return null;
  const [items, history, notes, proofs, payments, reasons, adjustments, itemChanges] = await Promise.all([
    db.from("order_items").select("*").eq("order_id", id),
    db.from("order_status_history").select("*").eq("order_id", id).order("created_at"),
    db.from("order_notes").select("*").eq("order_id", id).order("created_at", { ascending: false }),
    db.from("payment_proofs").select("*").eq("order_id", id).order("submitted_at", { ascending: false }),
    db.from("payments").select("*").eq("order_id", id).order("created_at"),
    db.from("cancellation_reasons").select("code, label_en, label_ar").eq("is_active", true).order("display_order"),
    db.from("order_adjustments").select("*").eq("order_id", id).order("created_at"),
    db.from("order_item_changes").select("*").eq("order_id", id).order("created_at"),
  ]);
  const ids = new Set<string>();
  for (const h of history.data ?? []) if (h.changed_by) ids.add(h.changed_by);
  for (const n of notes.data ?? []) if (n.created_by) ids.add(n.created_by);
  for (const a of adjustments.data ?? []) if (a.created_by) ids.add(a.created_by);
  for (const c of itemChanges.data ?? []) if (c.created_by) ids.add(c.created_by);
  if (order.cancelled_by) ids.add(order.cancelled_by);
  const people: Record<string, string> = {};
  if (ids.size) {
    const { data: ps } = await db.from("profiles").select("id, full_name").in("id", [...ids]);
    for (const p of ps ?? []) people[p.id] = p.full_name || p.id.slice(0, 8);
  }
  return { order, items: items.data ?? [], history: history.data ?? [], notes: notes.data ?? [], proofs: proofs.data ?? [], payments: payments.data ?? [], adjustments: adjustments.data ?? [], itemChanges: itemChanges.data ?? [], reasons: reasons.data ?? [], people };
}

/** Short-lived (5 min) signed link, created with the reviewer's own session: storage RLS requires payments.view. */
export async function proofUrl(path: string | null): Promise<string | null> {
  if (!path) return null;
  const db = await staffDb();
  const { data } = await db.storage.from("payment-proofs").createSignedUrl(path, 300);
  return data?.signedUrl ?? null;
}

export async function verificationQueue() {
  const db = await staffDb();
  const [wait, other] = await Promise.all([
    db.from("orders").select(LIST_COLS).eq("status", "AWAITING_PAYMENT_VERIFICATION").order("updated_at", { ascending: true }).limit(200),
    db.from("orders").select(LIST_COLS).eq("status", "AWAITING_PAYMENT").eq("payment_method", "INSTAPAY").order("created_at", { ascending: true }).limit(100),
  ]);
  return { waiting: (wait.data ?? []) as OrderRow[], other: (other.data ?? []) as OrderRow[] };
}

export async function listZones() {
  const db = await staffDb();
  const { data } = await db.from("delivery_zones").select("*").order("display_order").order("name_en");
  return data ?? [];
}
export async function listDiscounts() {
  const db = await staffDb();
  const { data } = await db.from("discount_codes").select("*").order("created_at", { ascending: false });
  return data ?? [];
}
/** Sensitive row: RLS only returns it to holders of settings.manage_sensitive. */
export async function readInstapay() {
  const { data } = await (await staffDb()).from("business_settings").select("value").eq("key", "instapay").maybeSingle();
  return (data?.value ?? {}) as { link?: string; account_name?: string; account_handle?: string; instructions_en?: string; instructions_ar?: string };
}

export type DeliveryPricing = { mode: "ZONE" | "DISTANCE"; shop_lat: number | null; shop_lng: number | null; base_fee: number; per_km: number; min_fee: number; max_km: number | null; free_from: number | null };
export async function readDeliveryPricing(): Promise<DeliveryPricing> {
  const { data } = await (await staffDb()).from("business_settings").select("value").eq("key", "delivery_pricing").maybeSingle();
  const v = (data?.value ?? {}) as Record<string, unknown>;
  const n = (x: unknown) => (x === null || x === undefined || x === "" ? null : Number(x));
  return { mode: v.mode === "DISTANCE" ? "DISTANCE" : "ZONE", shop_lat: n(v.shop_lat), shop_lng: n(v.shop_lng), base_fee: n(v.base_fee) ?? 0, per_km: n(v.per_km) ?? 0, min_fee: n(v.min_fee) ?? 0, max_km: n(v.max_km), free_from: n(v.free_from) };
}
