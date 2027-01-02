import { NextResponse, type NextRequest } from "next/server";
import { normalizeShopifyOrder, verifyShopifyHmac, type ShopifyOrderPayload } from "@/lib/shopify/webhook";
import { kickOrderEmails } from "@/server/email/order-emails";
import { kickOrderPushes } from "@/server/push/order-push";
import { createAdminClient } from "@/server/supabase-admin";

export const dynamic = "force-dynamic";
const MAX_BODY = 2_000_000;
/** Topics that carry a full order. orders/paid repeats an order we already have; it only refreshes its payment state. */
const ORDER_TOPICS = new Set(["orders/create", "orders/paid", "orders/updated"]);

/**
 * Shopify > Settings > Notifications > Webhooks > "Order creation" (JSON) points here.
 * Every Shopify order is written straight into the ERP orders table, so it shows in the admin at once.
 */
export async function POST(req: NextRequest) {
  const secret = process.env.SHOPIFY_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "shopify is not configured" }, { status: 503 });
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_BODY) return NextResponse.json({ error: "too large" }, { status: 413 });
  const raw = await req.text();
  if (raw.length > MAX_BODY) return NextResponse.json({ error: "too large" }, { status: 413 });
  // Anyone can POST to a public URL. Only Shopify knows the secret, so only Shopify's requests get past this line.
  if (!(await verifyShopifyHmac(raw, req.headers.get("x-shopify-hmac-sha256"), secret))) return NextResponse.json({ error: "bad signature" }, { status: 401 });

  const shop = req.headers.get("x-shopify-shop-domain") ?? "";
  const allowed = process.env.SHOPIFY_SHOP_DOMAIN?.trim().toLowerCase();
  if (allowed && shop.toLowerCase() !== allowed) return NextResponse.json({ error: "unknown shop" }, { status: 403 });

  const topic = req.headers.get("x-shopify-topic") ?? "";
  if (!ORDER_TOPICS.has(topic)) return NextResponse.json({ ok: true, ignored: topic });       // 200: Shopify stops retrying

  let order;
  try { order = normalizeShopifyOrder(JSON.parse(raw) as ShopifyOrderPayload, shop); } catch { return NextResponse.json({ error: "bad order" }, { status: 400 }); }

  const { data, error } = await createAdminClient().rpc("import_shopify_order", { p: order });
  if (error) {
    console.error("shopify webhook: import failed", error.message);
    return NextResponse.json({ error: "import failed" }, { status: 500 });                   // 500: Shopify retries later
  }
  kickOrderPushes();
  kickOrderEmails();
  return NextResponse.json({ ok: true, ...(data as object) });
}
