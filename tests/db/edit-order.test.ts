import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "./harness";
import { fixtures, Session, type Fx } from "./helpers";

let db: PGlite;
let s: Session;
let f: Fx;
let bar: string;
beforeAll(async () => {
  db = await createDb();
  s = new Session(db);
}, 120_000);
beforeEach(async () => {
  await s.begin();
  f = await fixtures(s);
  await s.su();
  const p = (await s.q<{ id: string }>("insert into public.products (slug) values ('bar') returning id")).rows[0].id;
  await s.q("insert into public.product_translations (product_id, locale, name) values ($1,'en','Bar'),($1,'ar','بار')", [p]);
  bar = (await s.q<{ id: string }>("insert into public.product_variants (product_id, sku, price) values ($1,'BAR',40) returning id", [p])).rows[0].id;
  await s.q("update public.inventory set quantity = 10");
  await s.q("insert into public.variant_costs (variant_id, cost) values ($1, 60)", [f.variant]);
});
afterEach(async () => {
  await s.rollback();
});

/** 1 x 100 + delivery 30 = 130. */
async function place(method: "COD" | "INSTAPAY" = "COD") {
  const zone = (await s.q<{ id: string }>("select id from public.delivery_zones limit 1")).rows[0].id;
  await s.service();
  const r = await s.q<{ r: { order_id: string } }>("select public.place_order($1::jsonb) r", [JSON.stringify({
    items: [{ variant_id: f.variant, qty: 1 }], zone_id: zone, name: "Sara Ahmed", phone: "+201001234567", address_line: "12 Nile St, Maadi", payment_method: method, locale: "ar",
  })]);
  await s.su();
  return r.rows[0].r.order_id;
}
const SQL = "select public.edit_order_items($1, $2::jsonb, $3::jsonb, $4)";
const args = (id: string, items: unknown[], add: unknown[] = [], seen: string | null = null) => [id, JSON.stringify(items), JSON.stringify(add), seen];
type Item = { id: string; sku: string; quantity: number; line_total: string; product_name_ar: string | null };
const lines = async (id: string) => { await s.su(); return (await s.q<Item>("select * from public.order_items where order_id=$1 order by sku desc", [id])).rows; };
const order = async (id: string) => { await s.su(); return (await s.q<Record<string, string>>("select *, updated_at::text as seen from public.orders where id=$1", [id])).rows[0]; };
const stock = async (v: string) => { await s.su(); return (await s.q<{ quantity: number }>("select quantity from public.inventory where variant_id=$1", [v])).rows[0].quantity; };

describe("editing what is in an order", () => {
  it("one more of the same: total, stock and log follow; everything else stays", async () => {
    const id = await place();
    const before = await order(id);
    const [line] = await lines(id);
    await s.q("update public.product_variants set price = 500 where id = $1", [f.variant]);      // a later price change does not touch the customer's price
    await s.user(f.u.orders);
    await s.q(SQL, args(id, [{ item_id: line.id, qty: 2 }]));
    const after = await order(id);
    expect([after.subtotal, after.delivery_fee, after.total].map(Number)).toEqual([200, 30, 230]);
    for (const k of ["order_number", "status", "customer_name", "phone", "address_line", "discount", "payment_status", "created_at"]) expect(after[k], k).toEqual(before[k]);
    expect(await lines(id)).toMatchObject([{ id: line.id, quantity: 2 }]);
    expect(await stock(f.variant)).toBe(8);
    const log = (await s.q("select * from public.order_item_changes where order_id=$1", [id])).rows;
    expect(log).toMatchObject([{ old_quantity: 1, new_quantity: 2, created_by: f.u.orders }]);
  });

  it("adds another product at today's price, joins an identical line, and removes a line with its stock and cost", async () => {
    const id = await place();
    const [line] = await lines(id);
    await s.user(f.u.admin);
    await s.q(SQL, args(id, [], [{ variant_id: bar, qty: 2 }, { variant_id: f.variant, qty: 1 }]));
    expect(await lines(id)).toMatchObject([{ sku: "SKU-1", quantity: 2 }, { sku: "BAR", quantity: 2, product_name_ar: "بار" }]);
    expect(Number((await order(id)).total)).toBe(310);
    expect([await stock(f.variant), await stock(bar)]).toEqual([8, 8]);
    await s.user(f.u.admin);
    await s.q(SQL, args(id, [{ item_id: line.id, qty: 0 }]));
    expect(await lines(id)).toMatchObject([{ sku: "BAR", quantity: 2 }]);
    expect(Number((await order(id)).total)).toBe(110);
    expect(await stock(f.variant)).toBe(10);
  });

  it("cancelling after an edit returns the edited quantities to stock", async () => {
    const id = await place();
    const [line] = await lines(id);
    await s.user(f.u.orders);
    await s.q(SQL, args(id, [{ item_id: line.id, qty: 4 }]));
    await s.user(f.u.orders);
    await s.q("update public.orders set status='CANCELLED', cancellation_reason_code='other' where id=$1", [id]);
    expect(await stock(f.variant)).toBe(10);
  });

  it("refuses too much stock, no change, an empty order, bad numbers and a stale page", async () => {
    const id = await place();
    const [line] = await lines(id);
    const { seen } = await order(id);
    await s.user(f.u.orders);
    const bad = (i: unknown[], a: unknown[] = [], at: string | null = null) => s.denied(SQL, args(id, i, a, at));
    expect(await bad([{ item_id: line.id, qty: 50 }])).toMatch(/ORDER_ISSUES/);
    expect(await bad([], [{ variant_id: bar, qty: 11 }])).toMatch(/ORDER_ISSUES/);
    expect(await bad([{ item_id: line.id, qty: 1 }])).toMatch(/NO_CHANGE/);
    expect(await bad([{ item_id: line.id, qty: 0 }])).toMatch(/EMPTY_ORDER/);
    expect(await bad([{ item_id: line.id, qty: 100 }])).toMatch(/INVALID_QTY/);
    expect(await bad([{ item_id: line.id, qty: -1 }])).toMatch(/INVALID_QTY/);
    expect(await bad([{ item_id: f.variant, qty: 2 }])).toMatch(/INVALID_QTY/);
    expect(await bad([{ item_id: line.id, qty: 2 }], [], "2020-01-01T00:00:00Z")).toMatch(/ORDER_CHANGED/);
    await s.q(SQL, args(id, [{ item_id: line.id, qty: 2 }], [], seen));
    expect((await lines(id))[0].quantity).toBe(2);
  });

  it("needs the permission, and lines or totals still cannot be edited directly", async () => {
    const id = await place();
    const [line] = await lines(id);
    for (const who of [f.u.support, f.u.finance, f.u.custA, f.u.nobody]) {
      await s.user(who);
      await s.denied(SQL, args(id, [{ item_id: line.id, qty: 2 }]));
    }
    await s.anon();
    await s.denied(SQL, args(id, [{ item_id: line.id, qty: 2 }]));
    await s.user(f.u.admin);
    await s.denied("insert into public.order_item_changes (order_id, order_item_id, product_name_en, old_quantity, new_quantity, unit_price) values ($1,$2,'x',1,2,1)", [id, line.id]);
    for (const reset of [() => s.user(f.u.admin), () => s.service(), () => s.su()]) {
      await reset();
      await s.denied("update public.order_items set quantity = 2, line_total = 200 where id=$1", [line.id]);
      await s.denied("delete from public.order_items where id=$1", [line.id]);
      await s.denied("update public.orders set subtotal = 200, total = 230 where id=$1", [id]);
    }
    // even in the same transaction as a real edit, only the quantity may change
    await s.q(SQL, args(id, [{ item_id: line.id, qty: 2 }]));
    await s.denied("update public.order_items set unit_price = 1, line_total = 2 where id=$1", [line.id]);
    await s.denied("delete from public.order_item_changes");
  });

  it("InstaPay only before the transfer; never after delivery; allowed while out for delivery", async () => {
    const insta = await place("INSTAPAY");
    const [a] = await lines(insta);
    await s.user(f.u.orders);
    await s.q(SQL, args(insta, [{ item_id: a.id, qty: 2 }]));
    await s.service();
    await s.q("select public.record_payment_proof($1, 'WHATSAPP', null, null, null, null, null)", [insta]);
    await s.user(f.u.orders);
    expect(await s.denied(SQL, args(insta, [{ item_id: a.id, qty: 3 }]))).toMatch(/ORDER_LOCKED/);
    const cod = await place();
    const [b] = await lines(cod);
    await s.user(f.u.orders);
    for (const st of ["PREPARING", "READY_FOR_DELIVERY", "OUT_FOR_DELIVERY"]) await s.q("update public.orders set status=$2 where id=$1", [cod, st]);
    await s.q(SQL, args(cod, [{ item_id: b.id, qty: 2 }]));
    await s.q("update public.orders set status='DELIVERED' where id=$1", [cod]);
    expect(await s.denied(SQL, args(cod, [{ item_id: b.id, qty: 3 }]))).toMatch(/ORDER_LOCKED/);
  });
});
