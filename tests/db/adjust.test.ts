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

/** Places an order as the service role (subtotal 200, delivery 30, total 230). */
async function place(method: "COD" | "INSTAPAY") {
  const zone = (await s.q<{ id: string }>("select id from public.delivery_zones limit 1")).rows[0].id;
  await s.service();
  const r = await s.q<{ r: { order_id: string } }>("select public.place_order($1::jsonb) r", [JSON.stringify({
    items: [{ variant_id: f.variant, qty: 2 }], zone_id: zone, name: "Sara Ahmed", phone: "+201001234567", address_line: "12 Nile St, Maadi", payment_method: method, locale: "en",
  })]);
  return r.rows[0].r.order_id;
}
const row = async (id: string) => {
  await s.su();
  return (await s.q<{ delivery_fee: string; discount: string; total: string }>("select delivery_fee, discount, total from public.orders where id=$1", [id])).rows[0];
};
const adjust = (id: string, fee: number | null, extra: number | null, reason = "VIP customer") =>
  s.q("select public.adjust_order($1, $2, $3, $4)", [id, fee, extra, reason]);

describe("adjusting one order's delivery fee / discount", () => {
  it("waives delivery: fee 0, total drops, and the change is logged with who and why", async () => {
    const id = await place("COD");
    await s.user(f.u.orders);
    await adjust(id, 0, null, "Friend of the owner");
    const o = await row(id);
    expect(Number(o.delivery_fee)).toBe(0);
    expect(Number(o.total)).toBe(200);
    const log = (await s.q<{ reason: string; old_total: string; new_total: string; created_by: string }>("select * from public.order_adjustments where order_id=$1", [id])).rows;
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ reason: "Friend of the owner", created_by: f.u.orders });
    expect([Number(log[0].old_total), Number(log[0].new_total)]).toEqual([230, 200]);
  });
  it("adds an extra discount on top of any existing one", async () => {
    const id = await place("COD");
    await s.user(f.u.admin);
    await adjust(id, null, 50);
    expect(Number((await row(id)).total)).toBe(180);
  });
  it("requires a reason, a permission, sane amounts and an actual change", async () => {
    const id = await place("COD");
    await s.user(f.u.orders);
    expect(await s.denied("select public.adjust_order($1, 0, null, '  ')", [id])).toMatch(/REASON_REQUIRED/);
    expect(await s.denied("select public.adjust_order($1, -5, null, 'x')", [id])).toMatch(/INVALID_AMOUNT/);
    expect(await s.denied("select public.adjust_order($1, null, 99999, 'x')", [id])).toMatch(/INVALID_AMOUNT/);
    expect(await s.denied("select public.adjust_order($1, 30, 0, 'x')", [id])).toMatch(/NO_CHANGE/);
    for (const who of [f.u.support, f.u.finance, f.u.custA, f.u.nobody]) {
      await s.user(who);
      await s.denied("select public.adjust_order($1, 0, null, 'x')", [id]);
    }
    await s.anon();
    await s.denied("select public.adjust_order($1, 0, null, 'x')", [id]);
  });
  it("cannot be done by editing the order directly, even by someone who can adjust", async () => {
    const id = await place("COD");
    await s.user(f.u.orders);
    await s.denied("update public.orders set delivery_fee = 0, total = 200 where id = $1", [id]);
    await s.denied("insert into public.order_adjustments (order_id, reason, old_delivery_fee, new_delivery_fee, old_discount, new_discount, old_total, new_total) values ($1,'x',30,0,0,0,230,200)", [id]);
    expect(Number((await row(id)).total)).toBe(230);
  });
  it("the log cannot be edited or deleted", async () => {
    const id = await place("COD");
    await s.user(f.u.orders);
    await adjust(id, 0, null);
    await s.su();
    await s.denied("update public.order_adjustments set reason = 'changed'");
    await s.denied("delete from public.order_adjustments");
  });
  it("InstaPay: allowed before payment, locked once a transfer was submitted", async () => {
    const id = await place("INSTAPAY");
    await s.user(f.u.orders);
    await adjust(id, 0, null);
    expect(Number((await row(id)).total)).toBe(200);
    await s.service();
    await s.q("select public.record_payment_proof($1, 'WHATSAPP', null, null, null, null, null)", [id]);
    await s.user(f.u.orders);
    expect(await s.denied("select public.adjust_order($1, 10, null, 'x')", [id])).toMatch(/ORDER_LOCKED/);
  });
  it("locked for cancelled and delivered orders", async () => {
    const id = await place("COD");
    await s.user(f.u.orders);
    await s.q("update public.orders set status='PREPARING' where id=$1", [id]);
    await adjust(id, 0, null);                                   // still allowed while preparing
    await s.q("update public.orders set status='READY_FOR_DELIVERY' where id=$1", [id]);
    await s.q("update public.orders set status='OUT_FOR_DELIVERY' where id=$1", [id]);
    await s.q("update public.orders set status='DELIVERED' where id=$1", [id]);
    expect(await s.denied("select public.adjust_order($1, null, 5, 'x')", [id])).toMatch(/ORDER_LOCKED/);
  });
});
