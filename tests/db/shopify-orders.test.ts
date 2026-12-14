import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "./harness";
import { fixtures, Session, type Fx } from "./helpers";

let db: PGlite;
let s: Session;
let f: Fx;
beforeAll(async () => {
  db = await createDb();
  s = new Session(db);
}, 120_000);
beforeEach(async () => {
  await s.begin();
  f = await fixtures(s);
  await s.su();
  await s.q("update public.inventory set quantity = 10 where variant_id = $1", [f.variant]);
});
afterEach(async () => {
  await s.rollback();
});

const order = (over: Record<string, unknown> = {}) => ({
  shopify_id: "820982911946154508", shop: "melty.myshopify.com", name: "#1001", financial_status: "pending", gateway: "Cash on Delivery (COD)",
  customer_name: "Sara Ahmed", phone: "+20 100 123 4567", email: "sara@example.test", address_line: "12 Nile St", address_details: "Maadi, Cairo",
  zone_name: "Cairo delivery", notes: "Ring twice", locale: "ar", shipping: 30, discount: 0, total: 230,
  lines: [{ sku: "SKU-1", title: "Dark Box", variant_title: "", qty: 2, unit_price: 100 }], ...over,
});
const importAs = async (p: object) => {
  await s.service();
  return (await s.q<{ r: { order_id: string; order_number: string; replayed: boolean; unmatched: unknown[] } }>("select public.import_shopify_order($1::jsonb) r", [JSON.stringify(p)])).rows[0].r;
};

describe("Shopify orders land in the ERP orders table", () => {
  it("creates a confirmed SHOPIFY order with items, takes the stock and leaves a staff note", async () => {
    const r = await importAs(order());
    expect(r.replayed).toBe(false);
    await s.su();
    const o = (await s.q<Record<string, string>>("select * from public.orders where id=$1", [r.order_id])).rows[0];
    expect(o).toMatchObject({ source: "SHOPIFY", status: "CONFIRMED", payment_method: "COD", payment_status: "UNPAID", phone: "+201001234567", customer_locale: "ar", address_line: "12 Nile St" });
    expect([Number(o.subtotal), Number(o.delivery_fee), Number(o.total)]).toEqual([200, 30, 230]);
    const items = (await s.q<{ sku: string; quantity: number; line_total: string }>("select sku, quantity, line_total from public.order_items where order_id=$1", [r.order_id])).rows;
    expect(items).toEqual([{ sku: "SKU-1", quantity: 2, line_total: "200.00" }]);
    expect((await s.q<{ quantity: number }>("select quantity from public.inventory where variant_id=$1", [f.variant])).rows[0].quantity).toBe(8);
    const note = (await s.q<{ note: string }>("select note from public.order_notes where order_id=$1", [r.order_id])).rows[0].note;
    expect(note).toContain("#1001");
  });

  it("is idempotent: the same Shopify order twice creates one order and takes stock once", async () => {
    const a = await importAs(order());
    const b = await importAs(order({ financial_status: "paid" }));
    expect(b).toMatchObject({ order_id: a.order_id, replayed: true });
    await s.su();
    expect((await s.q("select 1 from public.orders where source='SHOPIFY'")).rows).toHaveLength(1);
    expect((await s.q<{ quantity: number }>("select quantity from public.inventory where variant_id=$1", [f.variant])).rows[0].quantity).toBe(8);
    expect((await s.q<{ financial_status: string }>("select financial_status from public.shopify_orders")).rows[0].financial_status).toBe("paid");
  });

  it("keeps the order when a SKU is unknown or stock is short, and says so in the note", async () => {
    const r = await importAs(order({ lines: [{ sku: "SKU-1", title: "Dark Box", qty: 50, unit_price: 100 }, { sku: "NOPE", title: "Mystery", variant_title: "Large", qty: 1, unit_price: 70 }], total: 5100 }));
    expect(r.unmatched).toHaveLength(1);
    await s.su();
    const note = (await s.q<{ note: string }>("select note from public.order_notes where order_id=$1", [r.order_id])).rows[0].note;
    expect(note).toContain("Mystery (Large) x1 [NOPE]");
    expect(note).toContain("Stock was short for: SKU-1");
    expect(note).toContain("Shopify total: 5100");
    expect((await s.q<{ quantity: number }>("select quantity from public.inventory where variant_id=$1", [f.variant])).rows[0].quantity).toBe(10);
  });

  it("InstaPay orders wait for payment like the website's; a missing phone still records the order", async () => {
    const r = await importAs(order({ gateway: "InstaPay", phone: "" }));
    await s.su();
    const o = (await s.q<Record<string, string>>("select status, payment_method, phone, whatsapp_number from public.orders where id=$1", [r.order_id])).rows[0];
    expect(o).toMatchObject({ status: "AWAITING_PAYMENT", payment_method: "INSTAPAY", phone: "shp-982911946154508", whatsapp_number: null });
  });

  it("only the server can call it, and only order staff can read the Shopify link table", async () => {
    await s.user(f.u.admin);
    expect(await s.denied("select public.import_shopify_order($1::jsonb)", [JSON.stringify(order())])).toMatch(/permission|forbidden/);
    await s.anon();
    expect(await s.denied("select public.import_shopify_order($1::jsonb)", [JSON.stringify(order())])).toMatch(/permission|forbidden/);
    await importAs(order());
    await s.user(f.u.orders);
    expect((await s.q("select * from public.shopify_orders")).rows).toHaveLength(1);
    await s.user(f.u.custA);
    expect((await s.q("select * from public.shopify_orders")).rows).toHaveLength(0);
  });
});
