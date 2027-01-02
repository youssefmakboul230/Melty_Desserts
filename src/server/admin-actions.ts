"use server";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { z } from "zod";
import { cairoLocalToIso } from "@/lib/admin/range";
import { detectImage, MAX_PROOF_BYTES } from "@/lib/checkout/proof-file";
import { canTransition, ORDER_STATUSES, type OrderStatus } from "@/lib/order-status";
import type { Permission } from "@/lib/permissions";
import { AuthzError, requirePermission } from "@/server/auth";
import { staffDb } from "@/server/admin-data";
import { createAdminClient } from "@/server/supabase-admin";
import { assignImageToOrder } from "@/server/whatsapp/assign";
import { noteUploadFailure } from "@/server/upload-failures";
import { kickMetaEvents } from "@/server/meta/capi";
import { kickNotifications } from "@/server/whatsapp/kick";

const locale = z.enum(["en", "ar"]);
const uuid = z.uuid();
const text = (max: number) => z.string().trim().max(max);
const str = (f: FormData, k: string) => String(f.get(k) ?? "");

type Kind = "ok" | "err";
function done(path: string, loc: string, kind: Kind, key: string): never {
  redirect(`/${loc}/admin/${path}${path.includes("?") ? "&" : "?"}${kind}=${encodeURIComponent(key)}`);
}
/** Runs the body after checking the permission on the server; maps failures to a redirect with a message key. */
async function guarded<T>(perm: Permission, loc: string, path: string, body: (user: { id: string }) => Promise<T>): Promise<T> {
  let user;
  try { user = (await requirePermission(perm)).user; } catch (e) {
    if (e instanceof AuthzError) done(path, loc, "err", "forbidden");
    throw e;
  }
  return body(user);
}
const dbError = (e: { message?: string; code?: string } | null) => (!e ? null : e.code === "42501" || /permission|not allowed|row-level/i.test(e.message ?? "") ? "forbidden" : /REASON_REQUIRED/.test(e.message ?? "") ? "reason" : /NOT_AWAITING|invalid status|ORDER_NOT_FOUND/.test(e.message ?? "") ? "state" : /ORDER_LOCKED/.test(e.message ?? "") ? "locked" : /INVALID_AMOUNT/.test(e.message ?? "") ? "amount" : /NO_CHANGE/.test(e.message ?? "") ? "nochange" : "failed");

// ------------------------------------------------------------------ orders
export async function changeStatusAction(f: FormData) {
  const loc = locale.catch("en").parse(f.get("locale")); const id = uuid.safeParse(str(f, "id")); const to = z.enum(ORDER_STATUSES).safeParse(str(f, "to"));
  if (!id.success || !to.success) done("orders", loc, "err", "invalid");
  const stage = z.enum(["new", "preparing", "ready", "delivery"]).safeParse(str(f, "back"));
  const path = stage.success ? `queue/${stage.data}` : `orders/${id.data}`;       // the queue boards send people back to the board
  await guarded("orders.update_status", loc, path, async () => {
    const db = await staffDb();
    const { data: o } = await db.from("orders").select("status").eq("id", id.data).maybeSingle();
    if (!o || !canTransition(o.status as OrderStatus, to.data) || to.data === "CANCELLED") done(path, loc, "err", "state");
    const { data, error } = await db.from("orders").update({ status: to.data }).eq("id", id.data).eq("status", o.status).select("id");
    const k = dbError(error); if (k) done(path, loc, "err", k);
    if (!data?.length) done(path, loc, "err", "state");
  });
  kickNotifications();
  done(path, loc, "ok", "status");
}

export async function addNoteAction(f: FormData) {
  const loc = locale.catch("en").parse(f.get("locale")); const id = uuid.safeParse(str(f, "id")); const note = text(1000).min(1).safeParse(str(f, "note"));
  if (!id.success || !note.success) done(id.success ? `orders/${id.data}` : "orders", loc, "err", "invalid");
  const path = `orders/${id.data}`;
  await guarded("orders.view", loc, path, async (u) => {
    const { error } = await (await staffDb()).from("order_notes").insert({ order_id: id.data, note: note.data, created_by: u.id });
    const k = dbError(error); if (k) done(path, loc, "err", k);
  });
  done(path, loc, "ok", "note");
}

export async function cancelOrderAction(f: FormData) {
  const loc = locale.catch("en").parse(f.get("locale")); const id = uuid.safeParse(str(f, "id"));
  const code = z.string().regex(/^[a-z_]+$/).safeParse(str(f, "code")); const custom = text(300).safeParse(str(f, "custom")); const note = text(1000).safeParse(str(f, "note"));
  if (!id.success || !code.success || !custom.success || !note.success) done(id.success ? `orders/${id.data}` : "orders", loc, "err", "invalid");
  const path = `orders/${id.data}`;
  if (code.data === "other" && !custom.data) done(path, loc, "err", "reason");
  const notify = f.get("notify") === "on";
  await guarded("orders.cancel", loc, path, async (u) => {
    const db = await staffDb();
    const { data: o } = await db.from("orders").select("status, customer_id, customer_locale").eq("id", id.data).maybeSingle();
    if (!o || o.status === "CANCELLED" || o.status === "DELIVERED") done(path, loc, "err", "state");
    const { data, error } = await db.from("orders").update({ status: "CANCELLED", cancellation_reason_code: code.data, cancellation_reason: custom.data || null }).eq("id", id.data).eq("status", o.status).select("id, order_number, customer_name, total");
    const k = dbError(error); if (k) done(path, loc, "err", k);
    if (!data?.length) done(path, loc, "err", "state");
    if (note.data) await db.from("order_notes").insert({ order_id: id.data, note: `[Cancellation] ${note.data}`, created_by: u.id });
    if (notify) {
      // Queue only: a messaging problem can never undo the cancellation. WhatsApp sending arrives in Milestone 6.
      const lang = o.customer_locale === "ar" ? "ar" : "en";
      const { data: r } = await db.from("cancellation_reasons").select("label_en, label_ar").eq("code", code.data).maybeSingle();
      const reason = custom.data || (r ? (lang === "ar" ? r.label_ar : r.label_en) : code.data);
      await createAdminClient().from("notifications").insert({
        order_id: id.data, customer_id: o.customer_id, channel: "WHATSAPP", template_key: "order_cancelled", locale: lang,
        payload: { order_number: data[0].order_number, name: data[0].customer_name, reason }, dedupe_key: `${id.data}:order_cancelled`,
      });
    }
  });
  kickNotifications();
  done(path, loc, "ok", "cancelled");
}

export async function verifyPaymentAction(f: FormData) {
  const loc = locale.catch("en").parse(f.get("locale")); const id = uuid.safeParse(str(f, "id")); const action = z.enum(["CONFIRMED", "REJECTED", "REQUESTED_NEW"]).safeParse(str(f, "action"));
  const notes = text(500).safeParse(str(f, "notes"));
  if (!id.success || !action.success || !notes.success) done("payments", loc, "err", "invalid");
  const path = `orders/${id.data}`;
  if (action.data !== "CONFIRMED" && !notes.data) done(path, loc, "err", "reason");
  await guarded("payments.verify", loc, path, async () => {
    const { error } = await (await staffDb()).rpc("verify_payment", { p_order: id.data, p_action: action.data, p_notes: notes.data || null });
    const k = dbError(error); if (k) done(path, loc, "err", k);
  });
  kickNotifications();
  kickMetaEvents();                                        // InstaPay Purchase is sent when the payment is confirmed
  done(path, loc, "ok", action.data === "CONFIRMED" ? "verified" : action.data === "REJECTED" ? "rejected" : "requested");
}

/** Staff hand-off: the customer sent the screenshot on WhatsApp. Optionally attach it; the order then waits for verification. */
export async function recordWhatsappProofAction(f: FormData) {
  const loc = locale.catch("en").parse(f.get("locale")); const id = uuid.safeParse(str(f, "id"));
  if (!id.success) done("orders", loc, "err", "invalid");
  const path = `orders/${id.data}`;
  await guarded("payments.verify", loc, path, async () => {
    const file = f.get("file");
    let storage: { path: string; mime: string; size: number; sha: string } | null = null;
    const admin = createAdminClient();
    if (file instanceof File && file.size > 0) {
      if (file.size > MAX_PROOF_BYTES) done(path, loc, "err", "file");
      const bytes = new Uint8Array(await file.arrayBuffer());
      const kind = detectImage(bytes);
      if (!kind) done(path, loc, "err", "file");
      const sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((x) => x.toString(16).padStart(2, "0")).join("");
      const p = `${id.data}/${randomUUID()}.${kind.ext}`;
      const up = await admin.storage.from("payment-proofs").upload(p, bytes, { contentType: kind.mime, upsert: false });
      if (up.error) {
        await noteUploadFailure(admin, "payment-proofs", "admin", up.error.message, bytes.length);
        done(path, loc, "err", "failed");
      }
      storage = { path: p, mime: kind.mime, size: bytes.length, sha };
    }
    const { error } = await admin.rpc("record_payment_proof", { p_order: id.data, p_source: "WHATSAPP", p_path: storage?.path ?? null, p_mime: storage?.mime ?? null, p_size: storage?.size ?? null, p_sha256: storage?.sha ?? null, p_whatsapp_from: null });
    if (error) {
      if (storage) await admin.storage.from("payment-proofs").remove([storage.path]);
      done(path, loc, "err", /duplicate|unique/i.test(error.message) ? "duplicate" : /PROOF_NOT_ACCEPTED/.test(error.message) ? "state" : "failed");
    }
  });
  kickNotifications();
  done(path, loc, "ok", "proof");
}

/** An unmatched WhatsApp picture is attached to the order it pays for. The order then waits for verification. */
export async function assignProofAction(f: FormData) {
  const loc = locale.catch("en").parse(f.get("locale")); const message = uuid.safeParse(str(f, "message")); const order = uuid.safeParse(str(f, "order"));
  if (!message.success || !order.success) done("payments", loc, "err", "invalid");
  await guarded("payments.verify", loc, "payments", async () => {
    const result = await assignImageToOrder(createAdminClient(), message.data, order.data);
    if (result !== "ok") done("payments", loc, "err", result);
  });
  kickNotifications();
  done(`orders/${order.data}`, loc, "ok", "proof");
}

/** Waive/change the delivery fee or add a discount on ONE order. The database logs who/why and enforces the rules. */
export async function adjustOrderAction(f: FormData) {
  const loc = locale.catch("en").parse(f.get("locale")); const id = uuid.safeParse(str(f, "id"));
  const reason = text(300).min(1).safeParse(str(f, "reason"));
  const free = f.get("free") === "1";
  const fee = free ? z.number().parse(0) : optNum(100000).safeParse(str(f, "fee"));
  const extra = optNum(100000).safeParse(str(f, "extra"));
  if (!id.success || !extra.success || (!free && !(fee as { success: boolean }).success)) done(id.success ? `orders/${id.data}` : "orders", loc, "err", "invalid");
  const path = `orders/${id.data}`;
  if (!reason.success) done(path, loc, "err", "reason");
  const newFee = free ? 0 : (fee as { data: number | null }).data;
  await guarded("orders.adjust_price", loc, path, async () => {
    const { error } = await (await staffDb()).rpc("adjust_order", { p_order: id.data, p_delivery_fee: newFee, p_extra_discount: extra.data, p_reason: reason.data });
    const k = dbError(error); if (k) done(path, loc, "err", k);
  });
  done(path, loc, "ok", "adjusted");
}

export async function markCodCollectedAction(f: FormData) {
  const loc = locale.catch("en").parse(f.get("locale")); const id = uuid.safeParse(str(f, "id"));
  if (!id.success) done("orders", loc, "err", "invalid");
  const path = `orders/${id.data}`;
  await guarded("orders.update_status", loc, path, async (u) => {
    const db = await staffDb();
    const { data, error } = await db.from("orders").update({ payment_status: "PAID" }).eq("id", id.data).eq("payment_method", "COD").eq("status", "DELIVERED").eq("payment_status", "UNPAID").select("total");
    const k = dbError(error); if (k) done(path, loc, "err", k);
    if (!data?.length) done(path, loc, "err", "state");
    await createAdminClient().from("payments").insert({ order_id: id.data, kind: "COD_COLLECTED", amount: data[0].total, recorded_by: u.id });
  });
  done(path, loc, "ok", "collected");
}

export async function markRefundedAction(f: FormData) {
  const loc = locale.catch("en").parse(f.get("locale")); const id = uuid.safeParse(str(f, "id")); const note = text(500).safeParse(str(f, "note"));
  if (!id.success || !note.success) done("orders", loc, "err", "invalid");
  const path = `orders/${id.data}`;
  await guarded("payments.refund_record", loc, path, async (u) => {
    const db = await staffDb();
    const { data, error } = await db.from("orders").update({ payment_status: "REFUNDED" }).eq("id", id.data).eq("payment_status", "REFUND_REVIEW").select("total");
    const k = dbError(error); if (k) done(path, loc, "err", k);
    if (!data?.length) done(path, loc, "err", "state");
    await db.from("payments").insert({ order_id: id.data, kind: "REFUND_RECORDED", amount: data[0].total, note: note.data || null, recorded_by: u.id });
  });
  done(path, loc, "ok", "refunded");
}

// ------------------------------------------------------------------ settings
const money = z.coerce.number().min(0).max(100000);
const optNum = (max: number) => z.preprocess((v) => (v === "" || v == null ? null : v), z.coerce.number().min(0).max(max).nullable());
const optInt = (max: number) => z.preprocess((v) => (v === "" || v == null ? null : v), z.coerce.number().int().min(0).max(max).nullable());

const zoneSchema = z.object({ governorate: z.preprocess((v) => v || null, z.enum(["CAIRO", "GIZA"]).nullable()), distance_km: optNum(9999), name_en: text(120).min(1), name_ar: text(120).min(1), fee: money, free_delivery_threshold: optNum(100000).refine((v) => v === null || v > 0), display_order: z.coerce.number().int().min(0).max(9999), is_active: z.boolean() });

export async function saveZoneAction(f: FormData) {
  const loc = locale.catch("en").parse(f.get("locale")); const id = str(f, "id");
  const p = zoneSchema.safeParse({ governorate: str(f, "governorate"), distance_km: str(f, "distance_km"), name_en: str(f, "name_en"), name_ar: str(f, "name_ar"), fee: str(f, "fee"), free_delivery_threshold: str(f, "free_delivery_threshold"), display_order: str(f, "display_order") || "0", is_active: f.get("is_active") === "on" });
  if (!p.success || (id && !uuid.safeParse(id).success)) done("settings/delivery", loc, "err", "invalid");
  await guarded("delivery.manage", loc, "settings/delivery", async () => {
    const db = await staffDb();
    const { error } = id ? await db.from("delivery_zones").update(p.data).eq("id", id) : await db.from("delivery_zones").insert(p.data);
    const k = dbError(error); if (k) done("settings/delivery", loc, "err", k);
  });
  done("settings/delivery", loc, "ok", "saved");
}
const pricingSchema = z.object({
  mode: z.enum(["ZONE", "DISTANCE"]),
  shop_lat: z.preprocess((v) => (v === "" || v == null ? null : v), z.coerce.number().min(-90).max(90).nullable()),
  shop_lng: z.preprocess((v) => (v === "" || v == null ? null : v), z.coerce.number().min(-180).max(180).nullable()),
  base_fee: money, per_km: money, min_fee: money, max_km: optNum(5000).refine((v) => v === null || v > 0), free_from: optNum(1_000_000).refine((v) => v === null || v > 0),
}).refine((d) => d.mode !== "DISTANCE" || (d.shop_lat !== null && d.shop_lng !== null));

/** Delivery pricing mode: fixed fee per area, or base + per-km from the shop. Free delivery stays off unless a threshold is entered; by area, it is written to every area. */
export async function saveDeliveryPricingAction(f: FormData) {
  const loc = locale.catch("en").parse(f.get("locale"));
  const raw = { mode: str(f, "mode"), shop_lat: str(f, "shop_lat"), shop_lng: str(f, "shop_lng"), base_fee: str(f, "base_fee") || "0", per_km: str(f, "per_km") || "0", min_fee: str(f, "min_fee") || "0", max_km: str(f, "max_km"), free_from: str(f, "free_from") };
  const p = pricingSchema.safeParse(raw);
  if (!p.success) done("settings/delivery", loc, "err", "invalid");
  await guarded("settings.manage", loc, "settings/delivery", async (u) => {
    const { data, error } = await (await staffDb()).from("business_settings").update({ value: p.data, updated_by: u.id }).eq("key", "delivery_pricing").select("key");
    const k = dbError(error); if (k) done("settings/delivery", loc, "err", k);
    if (!data?.length) done("settings/delivery", loc, "err", "failed");
    if (p.data.mode === "ZONE") {      // the price of an order is worked out from the area's own row
      const from = p.data.free_from;
      const zones = (await staffDb()).from("delivery_zones").update({ free_delivery_threshold: from });
      const { error: zoneError } = await (from === null ? zones.not("free_delivery_threshold", "is", null) : zones.or(`free_delivery_threshold.is.null,free_delivery_threshold.neq.${from}`));
      const zk = dbError(zoneError); if (zk) done("settings/delivery", loc, "err", zk);
    }
  });
  done("settings/delivery", loc, "ok", "pricing");
}

export async function deleteZoneAction(f: FormData) {
  const loc = locale.catch("en").parse(f.get("locale")); const id = uuid.safeParse(str(f, "id"));
  if (!id.success) done("settings/delivery", loc, "err", "invalid");
  await guarded("delivery.manage", loc, "settings/delivery", async () => {
    const { error } = await (await staffDb()).from("delivery_zones").delete().eq("id", id.data);   // past orders keep their own zone snapshot
    const k = dbError(error); if (k) done("settings/delivery", loc, "err", k);
  });
  done("settings/delivery", loc, "ok", "deleted");
}

const discountSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,32}$/), kind: z.enum(["PERCENT", "FIXED"]), value: z.coerce.number().gt(0).max(100000),
  max_discount: optNum(100000).refine((v) => v === null || v > 0), min_subtotal: money, max_uses: optInt(1_000_000).refine((v) => v === null || v > 0),
  starts_at: z.string().max(40).nullable(), ends_at: z.string().max(40).nullable(), is_active: z.boolean(),
}).refine((d) => d.kind !== "PERCENT" || d.value <= 100);
const dateOrNull = (v: string) => (v ? cairoLocalToIso(v) ?? "bad" : null);     // staff type Cairo time

export async function saveDiscountAction(f: FormData) {
  const loc = locale.catch("en").parse(f.get("locale")); const id = str(f, "id");
  const p = discountSchema.safeParse({ code: str(f, "code"), kind: str(f, "kind"), value: str(f, "value"), max_discount: str(f, "max_discount"), min_subtotal: str(f, "min_subtotal") || "0", max_uses: str(f, "max_uses"), starts_at: dateOrNull(str(f, "starts_at")), ends_at: dateOrNull(str(f, "ends_at")), is_active: f.get("is_active") === "on" });
  if (!p.success || p.data.starts_at === "bad" || p.data.ends_at === "bad" || (id && !uuid.safeParse(id).success)) done("settings/discounts", loc, "err", "invalid");
  await guarded("settings.manage", loc, "settings/discounts", async () => {
    const db = await staffDb();
    const { error } = id ? await db.from("discount_codes").update(p.data).eq("id", id) : await db.from("discount_codes").insert(p.data);
    if (error?.code === "23505") done("settings/discounts", loc, "err", "exists");
    const k = dbError(error); if (k) done("settings/discounts", loc, "err", k);
  });
  done("settings/discounts", loc, "ok", "saved");
}
export async function deleteDiscountAction(f: FormData) {
  const loc = locale.catch("en").parse(f.get("locale")); const id = uuid.safeParse(str(f, "id"));
  if (!id.success) done("settings/discounts", loc, "err", "invalid");
  await guarded("settings.manage", loc, "settings/discounts", async () => {
    const { data, error } = await (await staffDb()).from("discount_codes").delete().eq("id", id.data).select("id");
    const k = dbError(error); if (k) done("settings/discounts", loc, "err", k);
    if (!data?.length) done("settings/discounts", loc, "err", "used");
  });
  done("settings/discounts", loc, "ok", "deleted");
}

const instapaySchema = z.object({
  link: z.string().trim().max(500).refine((v) => v === "" || /^https:\/\/[^\s]+$/.test(v)), account_name: text(120), account_handle: text(120), instructions_en: text(1000), instructions_ar: text(1000),
});
export async function saveInstapayAction(f: FormData) {
  const loc = locale.catch("en").parse(f.get("locale"));
  const p = instapaySchema.safeParse({ link: str(f, "link"), account_name: str(f, "account_name"), account_handle: str(f, "account_handle"), instructions_en: str(f, "instructions_en"), instructions_ar: str(f, "instructions_ar") });
  if (!p.success) done("settings/instapay", loc, "err", "invalid");
  await guarded("settings.manage_sensitive", loc, "settings/instapay", async (u) => {
    const { data, error } = await (await staffDb()).from("business_settings").update({ value: p.data, updated_by: u.id }).eq("key", "instapay").select("key");
    const k = dbError(error); if (k) done("settings/instapay", loc, "err", k);
    if (!data?.length) done("settings/instapay", loc, "err", "failed");
  });
  done("settings/instapay", loc, "ok", "saved");
}
