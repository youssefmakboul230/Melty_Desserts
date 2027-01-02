"use server";
import { placeError } from "@/lib/checkout/place-error";
import { checkoutSchema } from "@/lib/checkout/schema";
import { lineKey } from "@/lib/store/cart-core";
import { hashToken, makeOrderToken } from "@/lib/checkout/token";
import { verifiedLoyaltyCustomer } from "@/server/loyalty";
import { allowAttempt } from "@/server/rate-limit";
import { cookies, headers } from "next/headers";
import { kickOrderEmails } from "@/server/email/order-emails";
import { kickMetaEvents, saveOrderTracking } from "@/server/meta/capi";
import { kickOrderPushes } from "@/server/push/order-push";
import { createAdminClient } from "@/server/supabase-admin";
import { kickNotifications } from "@/server/whatsapp/kick";

export type QuoteLine = { key: string; choices: string | null; variantId: string; name: string; label: string | null; unit: number; qty: number; total: number };
export type QuoteIssue = { code: string; variant_id?: string; available?: number; min_subtotal?: number; max_km?: number; distance_km?: number };
export type Quote = { lines: QuoteLine[]; subtotal: number; deliveryFee: number; discount: number; total: number; code: string | null; issues: QuoteIssue[]; zone: { id: string | null; freeFrom: number | null; distanceKm: number | null } | null };

export type PlaceResult =
  | { ok: true; orderNumber: string; token: string; payment: "COD" | "INSTAPAY" }
  | { ok: false; error: "invalid" | "issues" | "rate_limit" | "loyalty" | "closed" | "unavailable" | "server"; issues?: QuoteIssue[]; fields?: string[] };

type RawQuote = {
  lines: { variant_id: string; picks?: string[] | null; choices_en?: string | null; choices_ar?: string | null; name_en: string; name_ar: string; label_en: string | null; label_ar: string | null; unit_price: number; qty: number; line_total: number }[];
  issues: QuoteIssue[]; subtotal: number; delivery_fee: number; discount: number; total: number; code: string | null; zone: { id: string | null; free_delivery_threshold: number | null; distance_km?: number } | null;
};

const itemsOf = (items: { variantId: string; qty: number; picks?: string[] }[]) => items.map((i) => ({ variant_id: i.variantId, qty: i.qty, picks: i.picks ?? null }));

/** Price preview for the checkout page. The numbers come from the database, not from the browser. */
export async function quoteAction(input: { items: { variantId: string; qty: number; picks?: string[] }[]; zoneId?: string | null; code?: string; lat?: number | null; lng?: number | null; locale: "en" | "ar" }): Promise<{ ok: true; quote: Quote } | { ok: false }> {
  const parsed = checkoutSchema.pick({ items: true, locale: true }).safeParse(input);
  const zoneOk = !input.zoneId || /^[0-9a-f-]{36}$/i.test(input.zoneId);
  const code = (input.code ?? "").trim().slice(0, 32);
  const geoOk = (input.lat == null && input.lng == null) || (typeof input.lat === "number" && typeof input.lng === "number" && Math.abs(input.lat) <= 90 && Math.abs(input.lng) <= 180);
  if (!parsed.success || !zoneOk || !geoOk || !/^[A-Za-z0-9_-]*$/.test(code)) return { ok: false };
  try {
    const { data, error } = await createAdminClient().rpc("compute_quote", { p_items: itemsOf(parsed.data.items), p_zone: input.zoneId || null, p_code: code || null, p_lat: input.lat ?? null, p_lng: input.lng ?? null });
    if (error || !data) return { ok: false };
    const q = data as RawQuote;
    const ar = parsed.data.locale === "ar";
    return {
      ok: true,
      quote: {
        lines: q.lines.map((l) => ({ key: lineKey({ variantId: l.variant_id, picks: l.picks ?? undefined }), choices: (ar ? l.choices_ar : l.choices_en) ?? null, variantId: l.variant_id, name: ar ? l.name_ar : l.name_en, label: (ar ? l.label_ar ?? l.label_en : l.label_en ?? l.label_ar) ?? null, unit: Number(l.unit_price), qty: l.qty, total: Number(l.line_total) })),
        subtotal: Number(q.subtotal), deliveryFee: Number(q.delivery_fee), discount: Number(q.discount), total: Number(q.total), code: q.code, issues: q.issues,
        zone: q.zone ? { id: q.zone.id, freeFrom: q.zone.free_delivery_threshold == null ? null : Number(q.zone.free_delivery_threshold), distanceKm: q.zone.distance_km == null ? null : Number(q.zone.distance_km) } : null,
      },
    };
  } catch {
    return { ok: false };
  }
}

/** Places the order. COD is confirmed at once; InstaPay waits for payment. Totals are recalculated by the database. */
export async function placeOrderAction(input: unknown): Promise<PlaceResult> {
  const parsed = checkoutSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid", fields: [...new Set(parsed.error.issues.map((i) => String(i.path[0] ?? "")))] };
  const d = parsed.data;
  if (d.website) return { ok: false, error: "invalid" };
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret) return { ok: false, error: "unavailable" };
  // The database also limits 5 orders per phone; this stops one sender inventing many phone numbers.
  // Mobile networks put hundreds of customers behind one address, so this must stay well above what a busy hour can bring.
  if (!(await allowAttempt("order", 300, 3600))) return { ok: false, error: "rate_limit" };
  try {
    const redeem = d.redeemPoints ?? 0;
    const loyal = redeem > 0 && d.loyaltyRef ? await verifiedLoyaltyCustomer([d.loyaltyRef], d.phone) : null;
    if (redeem > 0 && !loyal) return { ok: false, error: "loyalty" };
    const send = () => createAdminClient().rpc("place_order", {
      p: {
        items: itemsOf(d.items), zone_id: d.zoneId ?? null, lat: d.lat ?? null, lng: d.lng ?? null, code: d.code || null, name: d.name, phone: d.phone, whatsapp: d.whatsapp ?? null,
        address_line: d.addressLine, address_details: d.addressDetails ?? null, notes: d.notes ?? null,
        payment_method: d.paymentMethod, locale: d.locale, idempotency_key: d.idempotencyKey,
        redeem_points: redeem, loyalty_customer: loyal?.customerId ?? null,
      },
    });
    let { data, error } = await send();
    // The same checkout sent twice at once: the loser asks again and receives the order the winner created.
    if (error?.code === "23505") ({ data, error } = await send());
    if (error) {
      const kind = placeError(error.message);
      if (kind === "issues") {
        let issues: QuoteIssue[] = [];
        try { issues = JSON.parse(error.details ?? "[]") as QuoteIssue[]; } catch { /* keep empty */ }
        return { ok: false, error: "issues", issues };
      }
      if (kind === "server") console.error("place_order failed", error.code, error.message.slice(0, 120));
      return { ok: false, error: kind };
    }
    const r = data as { order_id: string; order_number: string; payment_method: "COD" | "INSTAPAY" };
    const token = await makeOrderToken(r.order_number, secret);
    // Stored hash lets staff revoke a link later; the link itself is rebuilt from the secret and never stored.
    await createAdminClient().from("order_access_tokens").upsert({ order_id: r.order_id, token_hash: await hashToken(token) }, { onConflict: "order_id" });
    if (d.tracking) {
      const h = await headers(); const c = await cookies();
      let url: string | undefined;
      try { const u = new URL(d.tracking.sourceUrl ?? ""); url = `${u.origin}${u.pathname}`; } catch { /* no usable URL */ }
      await saveOrderTracking(r.order_id, { consent: d.tracking.consent, fbp: c.get("_fbp")?.value, fbc: c.get("_fbc")?.value, ip: h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim(), ua: h.get("user-agent") ?? undefined, url });
    }
    kickOrderPushes();
    kickOrderEmails();                                    // the full order goes to the owner's inbox
    kickMetaEvents();                                     // COD Purchase goes to Meta now; failures are retried by the scheduled run
    kickNotifications();                                  // sends the "order confirmed" message right away (the scheduled run is the safety net)
    return { ok: true, orderNumber: r.order_number, token, payment: r.payment_method };
  } catch (e) {
    console.error("place_order exception", e instanceof Error ? e.message.slice(0, 120) : "unknown");
    return { ok: false, error: "server" };
  }
}
