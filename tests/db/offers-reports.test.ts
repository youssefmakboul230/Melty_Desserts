import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "./harness";
import { fixtures, makeOrder, Session, type Fx } from "./helpers";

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
  await s.q("update public.inventory set quantity = 50 where variant_id = $1", [f.variant]);
});
afterEach(async () => {
  await s.rollback();
});

type Quote = { subtotal: string | number; lines: { unit_price: number }[] };
const quote = async (variant = f.variant) => {
  await s.service();
  const zone = (await s.q<{ id: string }>("select id from public.delivery_zones limit 1")).rows[0].id;
  const r = await s.q<{ q: Quote }>("select public.compute_quote($1::jsonb, $2, null) q", [JSON.stringify([{ variant_id: variant, qty: 1 }]), zone]);
  return Number(r.rows[0].q.lines[0].unit_price);
};
const addOffer = (scope: string, percent: number, extra: { cat?: string; product?: string; start?: string; end?: string; active?: boolean } = {}) =>
  s.q("insert into public.offers (name_en, name_ar, scope, percent, category_id, product_id, starts_at, ends_at, is_active) values ('Sale','عرض',$1,$2,$3,$4,$5,$6,$7)",
    [scope, percent, extra.cat ?? null, extra.product ?? null, extra.start ?? null, extra.end ?? null, extra.active ?? true]);

describe("offers change the price the customer pays, decided inside the database", () => {
  it("no offer: list price. A site-wide 50% offer: half. Removing it restores the price", async () => {
    expect(await quote()).toBe(100);
    await s.su(); await addOffer("ALL", 50);
    expect(await quote()).toBe(50);
    await s.su(); await s.q("delete from public.offers");
    expect(await quote()).toBe(100);
  });
  it("a product offer only touches that product; a category offer only products in the category", async () => {
    await s.su();
    const cat = (await s.q<{ id: string }>("insert into public.categories (slug) values ('boxes') returning id")).rows[0].id;
    await addOffer("PRODUCT", 20, { product: f.hidden });
    expect(await quote()).toBe(100);
    await s.su(); await addOffer("CATEGORY", 30, { cat });
    expect(await quote()).toBe(100);
    await s.su(); await s.q("insert into public.product_categories (product_id, category_id) values ($1,$2)", [f.product, cat]);
    expect(await quote()).toBe(70);
    await s.su(); await addOffer("PRODUCT", 40, { product: f.product });
    expect(await quote()).toBe(60);              // the best offer wins, offers never stack
  });
  it("the size's own sale price still applies when it is better, and offers expire", async () => {
    await s.su();
    await s.q("update public.product_variants set sale_price = 60 where id=$1", [f.variant]);
    await addOffer("ALL", 10);
    expect(await quote()).toBe(60);              // 60 beats 90
    await s.su(); await s.q("delete from public.offers"); await addOffer("ALL", 50);
    expect(await quote()).toBe(50);              // 50 beats 60
    await s.su(); await s.q("delete from public.offers");
    await addOffer("ALL", 50, { end: "2020-01-01T00:00:00Z" }); await addOffer("ALL", 50, { start: "2999-01-01T00:00:00Z" }); await addOffer("ALL", 50, { active: false });
    expect(await quote()).toBe(60);              // expired, not started, switched off
  });
  it("rounds to whole piasters", async () => {
    await s.su(); await s.q("update public.product_variants set price = 99.99 where id=$1", [f.variant]); await addOffer("ALL", 33);
    expect(await quote()).toBe(66.99);
  });
  it("is enforced by constraints and permissions", async () => {
    await s.su();
    await s.denied("insert into public.offers (name_en,name_ar,scope,percent) values ('x','y','ALL',0)");
    await s.denied("insert into public.offers (name_en,name_ar,scope,percent) values ('x','y','ALL',95)");
    await s.denied("insert into public.offers (name_en,name_ar,scope,percent) values ('x','y','PRODUCT',10)");
    await s.denied("insert into public.offers (name_en,name_ar,scope,percent,starts_at,ends_at) values ('x','y','ALL',10,'2030-01-02','2030-01-01')");
    await addOffer("ALL", 10, { active: false });
    await s.anon(); expect((await s.q("select * from public.offers")).rows).toHaveLength(0);        // inactive offers are invisible to visitors
    await s.su(); await addOffer("ALL", 15);
    await s.anon(); expect((await s.q("select * from public.offers")).rows).toHaveLength(1);
    await s.denied("insert into public.offers (name_en,name_ar,scope,percent) values ('x','y','ALL',10)");
    for (const who of [f.u.support, f.u.orders, f.u.custA]) { await s.user(who); await s.denied("insert into public.offers (name_en,name_ar,scope,percent) values ('x','y','ALL',10)"); }
    await s.user(f.u.admin); await addOffer("ALL", 5);
  });
});

describe("expenses and bundles", () => {
  it("only finance people see or write expenses", async () => {
    await s.user(f.u.admin); await s.q("insert into public.expenses (category, amount, note) values ('ADS', 250, 'Instagram')");
    await s.user(f.u.finance); expect((await s.q("select * from public.expenses")).rows).toHaveLength(1);
    await s.denied("insert into public.expenses (category, amount) values ('ADS', 1)");
    for (const who of [f.u.support, f.u.orders, f.u.inventory, f.u.custA]) { await s.user(who); expect((await s.q("select * from public.expenses")).rows).toHaveLength(0); await s.denied("insert into public.expenses (category, amount) values ('ADS', 1)"); }
    await s.anon(); await s.denied("select * from public.expenses");
    await s.user(f.u.admin); await s.denied("insert into public.expenses (category, amount) values ('NOPE', 1)"); await s.denied("insert into public.expenses (category, amount) values ('ADS', 0)");
  });
  it("catalog managers define bundle contents; a component size in a bundle cannot be deleted", async () => {
    await s.user(f.u.admin);
    const b = (await s.q<{ id: string }>("insert into public.products (slug) values ('gift-set') returning id")).rows[0].id;
    await s.q("insert into public.bundle_items (bundle_product_id, variant_id, quantity) values ($1,$2,2)", [b, f.variant]);
    await s.denied("delete from public.product_variants where id=$1", [f.variant]);
    await s.denied("insert into public.bundle_items (bundle_product_id, variant_id, quantity) values ($1,$2,0)", [b, f.variant]);
    await s.user(f.u.support); await s.denied("insert into public.bundle_items (bundle_product_id, variant_id, quantity) values ($1,$2,1)", [b, f.variant]);
  });
});

describe("sales and profit reports", () => {
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  const range = [day(-2), day(2)];
  const place = async (method: "COD" | "INSTAPAY" = "COD") => makeOrder(s, f, { method });

  it("counts confirmed-or-later orders only, per Cairo day, with items net of discount and delivery separate", async () => {
    await s.su(); await s.q("insert into public.variant_costs (variant_id, cost) values ($1, 40)", [f.variant]);
    await place("COD"); await place("COD"); await place("INSTAPAY");              // 2 confirmed, 1 awaiting payment (not a sale)
    await s.su(); await s.q("update public.orders set status='CANCELLED', cancellation_reason='test' where id = (select id from public.orders where status='CONFIRMED' limit 1)");
    await s.user(f.u.finance);
    const sum = (await s.q<Record<string, string>>("select * from public.report_summary(current_date - 1, current_date + 1)")).rows[0];
    expect(Number(sum.orders)).toBe(1);
    expect(Number(sum.items_net)).toBe(100);
    expect(Number(sum.delivery)).toBe(30);
    expect(Number(sum.total_sales)).toBe(130);
    expect(Number(sum.cogs)).toBe(40);
    const daily = (await s.q<{ orders: number }>("select * from public.report_sales_daily(current_date - 2, current_date + 1)")).rows;
    expect(daily).toHaveLength(4);
    expect(daily.reduce((n, d) => n + d.orders, 0)).toBe(1);
  });
  it("per-product revenue, cost and profit, allocating the order discount, and flags lines with no cost", async () => {
    await place("COD");
    await s.user(f.u.admin); await s.q("select public.adjust_order((select id from public.orders where status='CONFIRMED' limit 1), null, 10, 'loyal customer')");
    await s.user(f.u.finance);
    let p = (await s.q<Record<string, string | null>>("select * from public.report_products($1,$2)", range)).rows;
    expect(p).toHaveLength(1);
    expect(Number(p[0].qty)).toBe(1);
    expect(Number(p[0].revenue)).toBe(90);
    expect(Number(p[0].lines_without_cost)).toBe(1);                   // no cost entered yet: profit is not trustworthy
    await s.su(); await s.q("insert into public.variant_costs (variant_id, cost) values ($1, 55)", [f.variant]);   // back-fills the earlier order
    await s.user(f.u.finance);
    p = (await s.q<Record<string, string | null>>("select * from public.report_products($1,$2)", range)).rows;
    expect(Number(p[0].cost)).toBe(55);
    expect(Number(p[0].profit)).toBe(35);
    expect(Number(p[0].lines_without_cost)).toBe(0);
  });
  it("reports.view sees sales but never cost or profit; others see nothing", async () => {
    await s.su(); await s.q("insert into public.variant_costs (variant_id, cost) values ($1, 55)", [f.variant]);
    await place("COD");
    await s.user(f.u.inventory);                                       // inventory_manager has reports.view but not finance.view
    const p = (await s.q<Record<string, string | null>>("select * from public.report_products($1,$2)", range)).rows[0];
    expect(Number(p.revenue)).toBe(100); expect(p.cost).toBeNull(); expect(p.profit).toBeNull();
    const sum = (await s.q<Record<string, string | null>>("select * from public.report_summary($1,$2)", range)).rows[0];
    expect(sum.cogs).toBeNull(); expect(sum.expenses).toBeNull();
    for (const who of [f.u.support, f.u.custA]) { await s.user(who); await s.denied("select * from public.report_summary($1,$2)", range); await s.denied("select * from public.report_sales_daily($1,$2)", range); }
    await s.anon(); await s.denied("select * from public.report_products($1,$2)", range);
    await s.user(f.u.finance); await s.denied("select * from public.report_summary($1,$2)", ["2030-01-02", "2030-01-01"]);
  });
  it("expenses fall into the summary by their date", async () => {
    await s.user(f.u.admin);
    await s.q("insert into public.expenses (spent_on, category, amount) values ('2026-03-01','ADS',100),('2026-03-15','PACKAGING',50),('2026-04-01','ADS',999)");
    const sum = (await s.q<Record<string, string>>("select * from public.report_summary('2026-03-01','2026-03-31')")).rows[0];
    expect(Number(sum.expenses)).toBe(150);
  });
});
