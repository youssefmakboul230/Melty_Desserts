import { safeEqual } from "@/lib/whatsapp/signature";

/**
 * Shopify signs every webhook: header `X-Shopify-Hmac-Sha256` = base64(HMAC-SHA256(raw body, secret)).
 * For webhooks made in Shopify admin (Settings > Notifications > Webhooks) the secret is the key shown on that page.
 */
const enc = new TextEncoder();

export async function shopifySignature(raw: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(raw)));
  let s = "";
  for (const b of mac) s += String.fromCharCode(b);
  return btoa(s);
}

/** True only for a well-formed header that matches the body. An empty secret never verifies anything. */
export async function verifyShopifyHmac(raw: string, header: string | null, secret: string | undefined): Promise<boolean> {
  if (!secret || !header || !/^[A-Za-z0-9+/]{43}=$/.test(header)) return false;
  return safeEqual(await shopifySignature(raw, secret), header);
}

type Money = string | number | null | undefined;
type Address = { name?: string | null; first_name?: string | null; last_name?: string | null; address1?: string | null; address2?: string | null; city?: string | null; province?: string | null; phone?: string | null; zip?: string | null } | null | undefined;
export type ShopifyOrderPayload = {
  id: number | string;
  admin_graphql_api_id?: string | null;
  name?: string;
  email?: string | null;
  contact_email?: string | null;
  phone?: string | null;
  note?: string | null;
  customer_locale?: string | null;
  financial_status?: string | null;
  gateway?: string | null;
  payment_gateway_names?: string[] | null;
  total_price?: Money;
  total_discounts?: Money;
  total_shipping_price_set?: { shop_money?: { amount?: Money } } | null;
  shipping_lines?: { title?: string | null; price?: Money }[] | null;
  shipping_address?: Address;
  billing_address?: Address;
  customer?: { first_name?: string | null; last_name?: string | null; phone?: string | null; email?: string | null; default_address?: Address } | null;
  line_items?: { sku?: string | null; title?: string | null; variant_title?: string | null; quantity?: number; price?: Money }[] | null;
};

const num = (v: Money) => { const n = Number(v ?? 0); return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0; };
const clean = (v: string | null | undefined) => (v ?? "").replace(/\s+/g, " ").trim();
const join = (...parts: (string | null | undefined)[]) => parts.map(clean).filter(Boolean).join(", ");

/** Turns a Shopify order (webhook body) into the small, validated shape import_shopify_order() takes. */
export function normalizeShopifyOrder(o: ShopifyOrderPayload, shop: string) {
  // admin_graphql_api_id ("gid://shopify/Order/123") keeps every digit even when the number is too big for JSON.parse.
  const id = /^gid:\/\/shopify\/Order\/(\d+)$/.exec(o.admin_graphql_api_id ?? "")?.[1] ?? String(o.id ?? "");
  if (!/^\d{1,19}$/.test(id)) throw new Error("order id missing");
  const ship = o.shipping_address ?? o.billing_address ?? o.customer?.default_address ?? null;
  const personName = clean(ship?.name) || join(ship?.first_name, ship?.last_name).replace(", ", " ") || [clean(o.customer?.first_name), clean(o.customer?.last_name)].filter(Boolean).join(" ");
  const phone = clean(ship?.phone) || clean(o.phone) || clean(o.customer?.phone) || clean(o.billing_address?.phone);
  const shipping = o.total_shipping_price_set?.shop_money?.amount != null
    ? num(o.total_shipping_price_set.shop_money.amount)
    : (o.shipping_lines ?? []).reduce((s, l) => s + num(l.price), 0);
  return {
    shopify_id: id,
    shop: clean(shop).slice(0, 255),
    name: clean(o.name).slice(0, 40) || `#${id}`,
    financial_status: clean(o.financial_status).slice(0, 40) || null,
    gateway: (o.payment_gateway_names?.filter(Boolean).join(", ") || clean(o.gateway)).slice(0, 120),
    customer_name: personName.slice(0, 160),
    phone: phone.slice(0, 40),
    email: clean(o.email || o.contact_email || o.customer?.email).slice(0, 200),
    address_line: join(ship?.address1, ship?.address2).slice(0, 300),
    address_details: join(ship?.city, ship?.province, ship?.zip).slice(0, 300),
    zone_name: (clean(o.shipping_lines?.[0]?.title) || clean(ship?.city) || "Shopify").slice(0, 120),
    notes: clean(o.note).slice(0, 500),
    locale: clean(o.customer_locale).slice(0, 10),
    shipping,
    discount: num(o.total_discounts),
    total: num(o.total_price),
    lines: (o.line_items ?? []).slice(0, 200).map((l) => ({
      sku: clean(l.sku).slice(0, 64),
      title: clean(l.title).slice(0, 200),
      variant_title: clean(l.variant_title).slice(0, 100),
      qty: Math.max(1, Math.min(10_000, Math.trunc(Number(l.quantity ?? 1)) || 1)),
      unit_price: num(l.price),
    })),
  };
}
