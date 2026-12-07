import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "./harness";
import { fixtures, Session, type Fx } from "./helpers";

let db: PGlite;
let s: Session;
let f: Fx;
let zone: string;
beforeAll(async () => {
  db = await createDb();
  s = new Session(db);
}, 120_000);
beforeEach(async () => {
  await s.begin();
  f = await fixtures(s);
  await s.q("update public.business_settings set value = jsonb_set(value, '{enabled}', 'true') where key = 'loyalty'");
  await s.q("update public.business_settings set value = '{\"mode\":\"ZONES\"}' where key = 'delivery_pricing'");
  await s.q("select public.adjust_stock($1, 500, 'RECEIVE', 'test', null)", [f.variant]);
  zone = (await s.q<{ id: string }>("select id from public.delivery_zones where name_en = 'Cairo' and fee = 30 order by created_at desc limit 1")).rows[0].id;
});
afterEach(async () => {
  await s.rollback();
});

let n = 0;
async function place(o: { qty?: number; redeem?: number; customer?: string; method?: "COD" | "INSTAPAY" } = {}) {
  await s.service();
  const p = {
    items: [{ variant_id: f.variant, qty: o.qty ?? 1 }], zone_id: zone, name: "Mona", phone: "+201111111111", address_line: "12 Nile Street",
    payment_method: o.method ?? "COD", locale: "en", idempotency_key: `key-${++n}-loyalty`, redeem_points: o.redeem ?? 0, loyalty_customer: o.customer ?? null,
  };
  const r = await s.q<{ r: { order_id: string; total: number } }>("select public.place_order($1::jsonb) r", [JSON.stringify(p)]);
  return r.rows[0].r;
}
const order = async (id: string) => {
  await s.su();
  return (await s.q<{ customer_id: string; total: string; loyalty_discount: string; loyalty_points_redeemed: number; order_number: string }>("select * from public.orders where id = $1", [id])).rows[0];
};
const balance = async (customer: string) => {
  await s.su();
  return (await s.q<{ balance: number }>("select balance from public.loyalty_accounts where customer_id = $1", [customer])).rows[0]?.balance ?? 0;
};
async function deliver(id: string) {
  await s.service();
  for (const st of ["PREPARING", "READY_FOR_DELIVERY", "OUT_FOR_DELIVERY", "DELIVERED"]) await s.q("update public.orders set status = $2 where id = $1", [id, st]);
}
const cancel = async (id: string) => {
  await s.service();
  await s.q("update public.orders set status = 'CANCELLED', cancellation_reason = 'test' where id = $1", [id]);
};
const grant = async (customer: string, points: number) => {
  await s.user(f.u.admin);
  await s.q("select public.loyalty_adjust($1, $2, 'test grant')", [customer, points]);
};

describe("earning", () => {
  it("earns on delivery only, on goods after discounts, never on delivery fee", async () => {
    const r = await place({ qty: 3 });
    const o = await order(r.order_id);
    expect(await balance(o.customer_id)).toBe(0);
    await deliver(r.order_id);
    expect(await balance(o.customer_id)).toBe(300);
  });
  it("earns nothing while the programme is switched off", async () => {
    await s.su();
    await s.q("update public.business_settings set value = jsonb_set(value, '{enabled}', 'false') where key = 'loyalty'");
    const r = await place({ qty: 2 });
    await deliver(r.order_id);
    expect(await balance((await order(r.order_id)).customer_id)).toBe(0);
  });
  it("never issues twice for the same order", async () => {
    const r = await place();
    await deliver(r.order_id);
    const c = (await order(r.order_id)).customer_id;
    await s.su();
    expect((await s.q<{ p: number }>("select public.loyalty_post($1, $2, 'EARN', 100, 'again') p", [c, r.order_id])).rows[0].p).toBe(0);
    expect(await balance(c)).toBe(100);
  });
  it("takes earned points back when the payment is refunded", async () => {
    const r = await place({ qty: 2 });
    await deliver(r.order_id);
    const c = (await order(r.order_id)).customer_id;
    await s.service();
    await s.q("update public.orders set payment_status = 'PAID' where id = $1 and payment_status <> 'PAID'", [r.order_id]);
    await s.q("update public.orders set payment_status = 'REFUND_REVIEW' where id = $1", [r.order_id]);
    await s.q("update public.orders set payment_status = 'REFUNDED' where id = $1", [r.order_id]);
    expect(await balance(c)).toBe(0);
  });
});

describe("redeeming", () => {
  it("applies whole units, reduces the total, and gives the points back on cancellation", async () => {
    const first = await place();
    const c = (await order(first.order_id)).customer_id;
    await grant(c, 2500);
    const r = await place({ qty: 5, redeem: 2000, customer: c });
    const o = await order(r.order_id);
    expect(Number(o.loyalty_discount)).toBe(20);
    expect(o.loyalty_points_redeemed).toBe(2000);
    expect(Number(o.total)).toBe(500 + 30 - 20);
    expect(await balance(c)).toBe(500);
    await cancel(r.order_id);
    expect(await balance(c)).toBe(2500);
  });
  it("respects the maximum share of the order", async () => {
    const c = (await order((await place()).order_id)).customer_id;
    await grant(c, 100000);
    await s.service();
    const q = (await s.q<{ q: { points: number; discount: number } }>("select public.loyalty_quote($1, 100) q", [c])).rows[0].q;
    expect(q).toMatchObject({ points: 5000, discount: 50 });                 // 50% of 100 EGP
  });
  it("offers nothing under the minimum balance", async () => {
    const c = (await order((await place()).order_id)).customer_id;
    await grant(c, 999);
    await s.service();
    expect((await s.q<{ q: { points: number } }>("select public.loyalty_quote($1, 1000) q", [c])).rows[0].q.points).toBe(0);
  });
  it("refuses more than the screen showed, someone else's points, and unverified redemption", async () => {
    const c = (await order((await place()).order_id)).customer_id;
    await grant(c, 3000);
    const call = (extra: object) => JSON.stringify({ items: [{ variant_id: f.variant, qty: 5 }], zone_id: zone, name: "Mona", phone: "+201111111111", address_line: "12 Nile Street", payment_method: "COD", locale: "en", ...extra });
    await s.service();
    for (const extra of [{ redeem_points: 9000, loyalty_customer: c }, { redeem_points: 1000, loyalty_customer: f.customerA }, { redeem_points: 1000 }])
      expect(await s.denied("select public.place_order($1::jsonb)", [call(extra)])).toContain("LOYALTY_CHANGED");
    expect(await balance(c)).toBe(3000);
  });
});

describe("access", () => {
  it("only loyalty.manage can adjust, with a reason, never below zero", async () => {
    for (const who of [f.u.support, f.u.orders, f.u.finance, f.u.custA]) {
      await s.user(who);
      await s.denied("select public.loyalty_adjust($1, 50, 'gift')", [f.customerA]);
    }
    await s.anon();
    await s.denied("select public.loyalty_adjust($1, 50, 'gift')", [f.customerA]);
    await s.user(f.u.admin);
    await s.denied("select public.loyalty_adjust($1, 50, '')", [f.customerA]);
    await s.denied("select public.loyalty_adjust($1, -1, 'too much')", [f.customerA]);
    await s.q("select public.loyalty_adjust($1, 50, 'gift')", [f.customerA]);
    expect(await balance(f.customerA)).toBe(50);
  });
  it("nobody outside the server can read quotes or write the ledger", async () => {
    for (const who of [f.u.admin, f.u.custA]) {
      await s.user(who);
      await s.denied("select public.loyalty_quote($1, 100)", [f.customerA]);
      await s.denied("select public.loyalty_post($1, null, 'ADJUST', 5, 'x')", [f.customerA]);
      await s.denied("update public.loyalty_accounts set balance = 999999");
    }
  });
});

describe("store open/closed", () => {
  it("takes no new website orders while the store is closed", async () => {
    await s.su();
    await s.q("update public.business_settings set value = jsonb_set(value, '{open}', 'false') where key = 'store_availability'");
    await s.service();
    expect(await s.denied("select public.place_order($1::jsonb)", [JSON.stringify({ items: [{ variant_id: f.variant, qty: 1 }], zone_id: zone, name: "Mona", phone: "+201111111111", address_line: "12 Nile Street", payment_method: "COD" })])).toContain("STORE_CLOSED");
  });
});

describe("reports", () => {
  it("counts sales without loyalty money, excludes cancelled orders, and splits new customers", async () => {
    const c = (await order((await place({ qty: 5 })).order_id)).customer_id;
    await grant(c, 1000);
    await place({ qty: 5, redeem: 1000, customer: c });
    const gone = await place();
    await cancel(gone.order_id);
    await s.user(f.u.admin);
    const day = (await s.q<{ d: string }>("select (now() at time zone 'Africa/Cairo')::date::text d")).rows[0].d;
    const sum = (await s.q<{ orders: number; items_net: string; total_sales: string }>("select * from public.report_summary($1,$1)", [day])).rows[0];
    expect(sum.orders).toBe(2);
    expect(Number(sum.items_net)).toBe(990);
    expect(Number(sum.total_sales)).toBe(1050);
    const b = (await s.q<{ r: { customers: object; cancellations: { orders: number }[]; loyalty: object; payments: { method: string; orders: number }[] } }>("select public.report_breakdown($1,$1) r", [day])).rows[0].r;
    expect(b.customers).toMatchObject({ buyers: 1, new: 1, returning: 0, repeat: 1 });
    expect(b.cancellations[0].orders).toBe(1);
    expect(b.payments).toEqual([{ method: "COD", orders: 2, total: 1050 }]);
    expect(b.loyalty).toMatchObject({ redeemed: 1000, adjusted: 1000, discount: 10, outstanding: 0 });
  });
  it("is closed to customers, anonymous visitors and staff without reports", async () => {
    for (const who of [f.u.custA, f.u.support]) {
      await s.user(who);
      await s.denied("select public.report_breakdown(current_date, current_date)");
    }
    await s.anon();
    await s.denied("select public.report_breakdown(current_date, current_date)");
  });
});

describe("staff accounts", () => {
  it("a non super admin with staff.manage cannot switch off a super admin", async () => {
    await s.su();
    await s.q("insert into public.role_permissions (role_id, permission_key) values ($1, 'staff.manage')", [f.roles.admin]);
    await s.user(f.u.admin);
    await s.denied("update public.profiles set is_active = false where id = $1", [f.u.superAdmin]);
    await s.q("update public.profiles set is_active = false where id = $1", [f.u.support]);
    await s.user(f.u.superAdmin);
    await s.q("update public.profiles set is_active = true where id = $1", [f.u.support]);
  });
});
