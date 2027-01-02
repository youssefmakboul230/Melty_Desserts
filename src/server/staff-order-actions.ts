"use server";
import { z } from "zod";
import { placeError, type PlaceError } from "@/lib/checkout/place-error";
import { checkoutSchema } from "@/lib/checkout/schema";
import { hashToken, makeOrderToken } from "@/lib/checkout/token";
import { requirePermission } from "@/server/auth";
import type { QuoteIssue } from "@/server/checkout";
import { kickOrderEmails } from "@/server/email/order-emails";
import { kickOrderPushes } from "@/server/push/order-push";
import { createAdminClient } from "@/server/supabase-admin";
import { kickNotifications } from "@/server/whatsapp/kick";

const schema = checkoutSchema.omit({ redeemPoints: true, loyaltyRef: true, website: true }).extend({ source: z.enum(["ADMIN", "WHATSAPP"]) });

export type StaffOrderResult =
  | { ok: true; id: string }
  | { ok: false; error: PlaceError | "forbidden" | "unavailable"; issues?: QuoteIssue[]; fields?: string[] };

/** A phone or chat order typed in by staff. Same database function as the website, so prices and stock behave the same. */
export async function createStaffOrderAction(input: unknown): Promise<StaffOrderResult> {
  let staffId: string;
  try {
    staffId = (await requirePermission("orders.create")).user.id;
  } catch {
    return { ok: false, error: "forbidden" };
  }
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid", fields: [...new Set(parsed.error.issues.map((i) => String(i.path[0] ?? "")))] };
  const d = parsed.data;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret) return { ok: false, error: "unavailable" };
  const db = createAdminClient();
  const { data, error } = await db.rpc("place_order", {
    p: {
      items: d.items.map((i) => ({ variant_id: i.variantId, qty: i.qty, picks: i.picks ?? null })), zone_id: d.zoneId ?? null, lat: d.lat ?? null, lng: d.lng ?? null, code: d.code || null,
      name: d.name, phone: d.phone, whatsapp: d.whatsapp ?? null, address_line: d.addressLine, address_details: d.addressDetails ?? null, notes: d.notes ?? null,
      payment_method: d.paymentMethod, locale: d.locale, idempotency_key: d.idempotencyKey, staff_id: staffId, source: d.source,
    },
  });
  if (error) {
    const kind = placeError(error.message);
    if (kind === "server") console.error("staff order failed", error.code, error.message.slice(0, 120));
    let issues: QuoteIssue[] | undefined;
    if (kind === "issues") try { issues = JSON.parse(error.details ?? "[]") as QuoteIssue[]; } catch { /* keep empty */ }
    return { ok: false, error: kind, issues };
  }
  const r = data as { order_id: string; order_number: string };
  await db.from("order_access_tokens").upsert({ order_id: r.order_id, token_hash: await hashToken(await makeOrderToken(r.order_number, secret)) }, { onConflict: "order_id" });
  kickNotifications();
  kickOrderPushes();
  kickOrderEmails();
  return { ok: true, id: r.order_id };
}
