import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildShopifyProductsCsv, productRows } from "@/lib/shopify/products-csv";
import { normalizeShopifyOrder, shopifySignature, verifyShopifyHmac } from "@/lib/shopify/webhook";

const rpc = vi.fn();
vi.mock("@/server/supabase-admin", () => ({ createAdminClient: () => ({ rpc }) }));
const KEYS = ["SHOPIFY_WEBHOOK_SECRET", "SHOPIFY_SHOP_DOMAIN"];
const saved: Record<string, string | undefined> = {};
beforeEach(() => { rpc.mockReset(); for (const k of KEYS) { saved[k] = process.env[k]; delete process.env[k]; } });
afterEach(() => { for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });

const hook = () => import("@/app/api/shopify/webhook/route");
const shopifyOrder = {
  id: 820982911946154508, admin_graphql_api_id: "gid://shopify/Order/820982911946154508", name: "#1001", email: "sara@example.test", financial_status: "pending", payment_gateway_names: ["Cash on Delivery (COD)"],
  total_price: "230.00", total_discounts: "0.00", total_shipping_price_set: { shop_money: { amount: "30.00" } }, shipping_lines: [{ title: "Cairo", price: "30.00" }],
  shipping_address: { first_name: "Sara", last_name: "Ahmed", address1: "12 Nile St", address2: "Floor 3", city: "Maadi", province: "Cairo", phone: "+20 100 123 4567" },
  customer_locale: "ar", note: "Ring twice",
  line_items: [{ sku: "MD-COOKIE-POPS-M", title: "Cookie Pops", variant_title: "Medium · 8 pops", quantity: 2, price: "90.00" }, { sku: "", title: "Gift wrap", quantity: 1, price: "20.00" }],
};
const post = async (body: string, headers: Record<string, string>) => (await hook()).POST(new NextRequest("http://localhost/api/shopify/webhook", { method: "POST", body, headers } as never));

describe("Shopify webhook signature", () => {
  it("accepts Shopify's base64 HMAC of the raw body and nothing else", async () => {
    const sig = await shopifySignature("{}", "s3cret");
    expect(await verifyShopifyHmac("{}", sig, "s3cret")).toBe(true);
    expect(await verifyShopifyHmac("{} ", sig, "s3cret")).toBe(false);
    expect(await verifyShopifyHmac("{}", sig, "other")).toBe(false);
    expect(await verifyShopifyHmac("{}", sig, undefined)).toBe(false);
    expect(await verifyShopifyHmac("{}", "abc", "s3cret")).toBe(false);
  });
});

describe("normalizeShopifyOrder", () => {
  it("keeps what the ERP needs: SKUs, quantities, money, customer and address", () => {
    const n = normalizeShopifyOrder(shopifyOrder, "melty.myshopify.com");
    expect(n).toMatchObject({ shopify_id: "820982911946154508", name: "#1001", customer_name: "Sara Ahmed", phone: "+20 100 123 4567", address_line: "12 Nile St, Floor 3", address_details: "Maadi, Cairo", zone_name: "Cairo", shipping: 30, discount: 0, total: 230, locale: "ar", gateway: "Cash on Delivery (COD)" });
    expect(n.lines).toEqual([{ sku: "MD-COOKIE-POPS-M", title: "Cookie Pops", variant_title: "Medium · 8 pops", qty: 2, unit_price: 90 }, { sku: "", title: "Gift wrap", variant_title: "", qty: 1, unit_price: 20 }]);
  });
  it("refuses a body without an order id", () => {
    expect(() => normalizeShopifyOrder({ id: "" } as never, "x")).toThrow();
  });
});

describe("POST /api/shopify/webhook", () => {
  const body = JSON.stringify(shopifyOrder);
  const signed = async (b = body, extra: Record<string, string> = {}) => ({ "x-shopify-hmac-sha256": await shopifySignature(b, "hooksecret"), "x-shopify-topic": "orders/create", "x-shopify-shop-domain": "melty.myshopify.com", ...extra });

  it("is off until the secret is configured", async () => {
    expect((await post(body, await signed())).status).toBe(503);
  });
  it("rejects missing or wrong signatures and other shops before touching the database", async () => {
    process.env.SHOPIFY_WEBHOOK_SECRET = "hooksecret";
    expect((await post(body, { "x-shopify-topic": "orders/create" })).status).toBe(401);
    expect((await post(body + " ", await signed())).status).toBe(401);
    process.env.SHOPIFY_SHOP_DOMAIN = "melty.myshopify.com";
    expect((await post(body, await signed(body, { "x-shopify-shop-domain": "evil.myshopify.com" }))).status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("records a signed order and answers 200; other topics are acknowledged and ignored", async () => {
    process.env.SHOPIFY_WEBHOOK_SECRET = "hooksecret";
    rpc.mockResolvedValue({ data: { order_id: "o1", order_number: "MD-10050", replayed: false, unmatched: [] }, error: null });
    const res = await post(body, await signed());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, order_number: "MD-10050" });
    expect(rpc).toHaveBeenCalledWith("import_shopify_order", { p: expect.objectContaining({ shopify_id: "820982911946154508" }) });
    rpc.mockClear();
    expect((await post(body, await signed(body, { "x-shopify-topic": "products/update" }))).status).toBe(200);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("answers 500 when the database refuses, so Shopify retries", async () => {
    process.env.SHOPIFY_WEBHOOK_SECRET = "hooksecret";
    rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await post(body, await signed())).status).toBe(500);
  });
});

describe("Shopify product CSV", () => {
  const product = {
    slug: "cookie-pops", category: "cookie-pops", nameEn: "Cookie Pops", nameAr: "كوكي بوبس", descriptionEn: "Cookie balls, \"half\" dipped.", descriptionAr: "كور كوكيز",
    variants: [{ sku: "S", labelEn: "Small · 4 pops", labelAr: null, price: 50, salePrice: 45, weightGrams: null }, { sku: "M", labelEn: "Medium · 8 pops", labelAr: null, price: 90, salePrice: null, weightGrams: 200 }],
    imageUrls: ["https://x.test/a.png", "https://x.test/b.png", "https://x.test/c.png"],
  };
  it("writes one row per size, sale prices as compare-at, images on their own rows, Arabic in metafields", () => {
    const rows = productRows(product);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ Title: "Cookie Pops", "URL handle": "cookie-pops", "Option1 name": "Size", "Option1 value": "Small · 4 pops", Price: "45.00", "Compare-at price": "50.00", Status: "Active", Collection: "Cookie pops", "product.metafields.custom.name_ar": "كوكي بوبس", "Product image URL": "https://x.test/a.png" });
    expect(rows[1]).toMatchObject({ SKU: "M", Price: "90.00", "Weight value (grams)": "200", "Image position": "2" });
    expect(rows[2]).toEqual({ "URL handle": "cookie-pops", "Product image URL": "https://x.test/c.png", "Image position": "3", "Image alt text": "Cookie Pops" });
  });
  it("imports unpriced products as drafts and escapes quotes", () => {
    const csv = buildShopifyProductsCsv([{ ...product, slug: "soon", variants: [{ sku: "Z", labelEn: null, labelAr: null, price: 0, salePrice: null, weightGrams: null }], imageUrls: [] }]);
    expect(csv.startsWith("﻿Title,URL handle,")).toBe(true);
    expect(csv).toContain(",Draft,");
    expect(csv).toContain('"<p>Cookie balls, ""half"" dipped.</p>"');
  });
});
