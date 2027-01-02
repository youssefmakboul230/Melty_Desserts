import "server-only";
import { createHash } from "node:crypto";
import { after } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { orderPushMessage } from "@/lib/push/order-message";
import { subscriptionSchema, type PushSubscriptionData } from "@/lib/push/subscription";
import { processOrderNotices, type NoticeResult } from "@/server/order-notices";
import { createAdminClient } from "@/server/supabase-admin";
import { sendPush, vapidKeys } from "./web-push";

type Db = SupabaseClient;
export const ORDER_PUSH_KEY = "owner_order_push";
/** Devices also live in `notifications`, one PENDING row each: the 90-day cleanup removes only SENT and SKIPPED rows, and the WhatsApp worker reads only its own channel. */
export const DEVICE_KEY = "push_device";
const WINDOW_MS = 24 * 3600_000;
const MAX_DEVICES = 6;
type Device = { id: string; sub: PushSubscriptionData; created: number };

const deviceKey = (endpoint: string) => `${DEVICE_KEY}:${createHash("sha256").update(endpoint).digest("hex")}`;
const keys = () => vapidKeys(process.env.SUPABASE_SECRET_KEY!);
const subject = () => process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://melty-eg.com";

/** Remembers a device for the staff member who is signed in on it. Repeating it keeps the original date. */
export async function saveDevice(db: Db, userId: string, sub: PushSubscriptionData): Promise<void> {
  const row = { user_id: userId, payload: sub };
  const { error } = await db.from("notifications").insert({ ...row, channel: "WEBSITE", template_key: DEVICE_KEY, locale: "ar", status: "PENDING", dedupe_key: deviceKey(sub.endpoint) });
  if (!error) return;
  if (error.code !== "23505") throw new Error(`push device: ${error.message}`);
  const again = await db.from("notifications").update(row).eq("dedupe_key", deviceKey(sub.endpoint));
  if (again.error) throw new Error(`push device: ${again.error.message}`);
}

export async function removeDevice(db: Db, endpoint: string): Promise<void> {
  const { error } = await db.from("notifications").delete().eq("dedupe_key", deviceKey(endpoint));
  if (error) throw new Error(`push device: ${error.message}`);
}

/** The newest devices of staff whose account is still active. */
async function devices(db: Db): Promise<Device[]> {
  const { data, error } = await db.from("notifications").select("id, payload, user_id, created_at").eq("template_key", DEVICE_KEY).order("created_at", { ascending: false }).limit(MAX_DEVICES);
  if (error) throw new Error(`push devices: ${error.message}`);
  const rows = (data ?? []) as { id: string; payload: unknown; user_id: string | null; created_at: string }[];
  if (!rows.length) return [];
  const { data: staff, error: e2 } = await db.from("profiles").select("id").eq("is_active", true).in("id", rows.map((r) => r.user_id).filter(Boolean));
  if (e2) throw new Error(`push staff: ${e2.message}`);
  const active = new Set((staff ?? []).map((p) => p.id));
  return rows.flatMap((r) => {
    const sub = subscriptionSchema.safeParse(r.payload);
    return sub.success && active.has(r.user_id) ? [{ id: r.id, sub: sub.data, created: Date.parse(r.created_at) }] : [];
  });
}

/** Sends every new order to every device. Nothing is sent or recorded while no device is turned on, and orders from before that are never sent. */
export async function processOrderPushes(db: Db, limit = 2, now = Date.now()): Promise<NoticeResult> {
  let list = await devices(db);
  if (!list.length) return { sent: 0, retry: 0 };
  return processOrderNotices(db, {
    key: ORDER_PUSH_KEY, since: Math.max(now - WINDOW_MS, Math.min(...list.map((d) => d.created))),
    deliver: async (orderId, noteId) => {
      const [order, note] = await Promise.all([
        db.from("orders").select("*, order_items(*)").eq("id", orderId).maybeSingle(),
        db.from("notifications").select("payload").eq("id", noteId).maybeSingle(),
      ]);
      if (!order.data) return "order_not_loaded";
      const o = order.data as Record<string, unknown> & { order_items: Record<string, unknown>[] | null };
      const message = orderPushMessage({
        id: orderId, number: String(o.order_number), name: String(o.customer_name), zone: o.delivery_zone_name ? String(o.delivery_zone_name) : null, total: Number(o.total), paymentMethod: String(o.payment_method),
        items: (o.order_items ?? []).map((i) => ({ name: String(i.product_name_ar || i.product_name_en), qty: Number(i.quantity) })),
      });
      // A retry goes only to the devices that did not take it the first time.
      const done = new Set((note.data?.payload as { done?: string[] } | null)?.done ?? []);
      const results = await Promise.all(list.filter((d) => !done.has(d.id)).map(async (d) => ({ d, error: await sendPush(d.sub, message, keys(), subject()) })));
      const gone = results.filter((r) => r.error === "gone").map((r) => r.d.id);
      if (gone.length) { await db.from("notifications").delete().in("id", gone); list = list.filter((d) => !gone.includes(d.id)); }
      const failed = results.filter((r) => r.error && r.error !== "gone");
      if (!failed.length) return null;
      await db.from("notifications").update({ payload: { done: [...done, ...results.filter((r) => !r.error).map((r) => r.d.id)] } }).eq("id", noteId);
      return failed[0].error;
    },
  }, limit, now);
}

export const sendTest = (sub: PushSubscriptionData) =>
  sendPush(sub, { title: "إشعارات الأوردرات شغالة ✅", body: "كل أوردر جديد هيوصلك هنا بالشكل ده.", url: "/ar/admin", tag: "test" }, keys(), subject());

/** Right after an order is saved: tell the phones without making anyone wait. The scheduled run is the safety net. */
export function kickOrderPushes(): void {
  try {
    after(async () => {
      try { await processOrderPushes(createAdminClient()); } catch (e) { console.error("order push failed", (e as Error).message); }
    });
  } catch { /* outside a request */ }
}
