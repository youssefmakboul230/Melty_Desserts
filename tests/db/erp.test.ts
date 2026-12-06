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
});
afterEach(async () => {
  await s.rollback();
});

describe("what the catalog screens do, as the signed-in staff user (RLS applies)", () => {
  it("an admin creates a product with translations, a size, categories, stock row and a private cost", async () => {
    await s.user(f.u.admin);
    const p = (await s.q<{ id: string }>("insert into public.products (slug, status) values ('new-cake','INACTIVE') returning id")).rows[0].id;
    await s.q("insert into public.product_translations (product_id, locale, name) values ($1,'en','New Cake'),($1,'ar','كيكة')", [p]);
    const v = (await s.q<{ id: string }>("insert into public.product_variants (product_id, sku, price) values ($1,'MD-ABC123',120) returning id", [p])).rows[0].id;
    await s.q("insert into public.variant_costs (variant_id, cost) values ($1, 70)", [v]);
    await s.q("insert into public.product_images (product_id, storage_path, is_primary) values ($1,$2,true)", [p, `${p}/00000000-0000-4000-8000-000000000aaa.jpg`]);
    expect((await s.q("select 1 from public.inventory where variant_id=$1", [v])).rows).toHaveLength(1); // the stock row appears automatically
    // a draft is invisible to the public, an active one is visible
    await s.anon();
    expect((await s.q("select 1 from public.products where id=$1", [p])).rows).toHaveLength(0);
    await s.user(f.u.admin);
    await s.q("update public.products set status='ACTIVE' where id=$1", [p]);
    await s.anon();
    expect((await s.q("select 1 from public.products where id=$1", [p])).rows).toHaveLength(1);
    await s.denied("select * from public.variant_costs");
  });
  it("support / order staff cannot create or edit products, sizes or photos", async () => {
    for (const who of [f.u.support, f.u.orders, f.u.custA]) {
      await s.user(who);
      await s.denied("insert into public.products (slug) values ('x-y')");
      await s.noRows("update public.product_variants set price = 1");
      await s.noRows("update public.products set status='ARCHIVED'");
    }
  });
  it("a size with orders cannot be deleted, one without can; a product with sizes gone can be deleted", async () => {
    await makeOrder(s, f);
    await s.user(f.u.admin);
    await s.denied("delete from public.product_variants where id=$1", [f.variant]);
    const p = (await s.q<{ id: string }>("insert into public.products (slug) values ('tmp-p') returning id")).rows[0].id;
    await s.q("insert into public.product_variants (product_id, sku, price) values ($1,'TMP-1',5)", [p]);
    await s.q("delete from public.product_variants where product_id=$1", [p]);
    const gone = await s.q("delete from public.products where id=$1 returning id", [p]);
    expect(gone.rows).toHaveLength(1);
  });
  it("sale price must stay below the price", async () => {
    await s.user(f.u.admin);
    await s.denied("update public.product_variants set sale_price = 150 where id=$1", [f.variant]);
    await s.q("update public.product_variants set sale_price = 80 where id=$1", [f.variant]);
  });
});

describe("what the inventory and customer screens do", () => {
  it("inventory managers receive, damage and correct stock through adjust_stock, with reasons", async () => {
    await s.user(f.u.inventory);
    await s.q("select public.adjust_stock($1, 20, 'RECEIVE')", [f.variant]);
    await s.q("select public.adjust_stock($1, -3, 'DAMAGE', 'dropped')", [f.variant]);
    await s.denied("select public.adjust_stock($1, -1, 'DAMAGE')", [f.variant]);
    await s.denied("select public.adjust_stock($1, -999, 'MANUAL_CORRECTION', 'oops')", [f.variant]);
    expect((await s.q<{ quantity: number }>("select quantity from public.inventory where variant_id=$1", [f.variant])).rows[0].quantity).toBe(17);
    expect((await s.q("select * from public.inventory_movements where variant_id=$1", [f.variant])).rows).toHaveLength(2);
    await s.user(f.u.support);
    await s.denied("select public.adjust_stock($1, 5, 'RECEIVE')", [f.variant]);
  });
  it("support staff edit customers and add private notes; order staff only view", async () => {
    await s.user(f.u.support);
    await s.q("update public.customers set full_name='Alice B', email='a@b.co' where id=$1", [f.customerA]);
    await s.q("insert into public.customer_notes (customer_id, note, created_by) values ($1,'prefers no nuts',$2)", [f.customerA, f.u.support]);
    await s.user(f.u.orders);
    expect((await s.q("select * from public.customers")).rows.length).toBeGreaterThan(0);
    await s.noRows("update public.customers set full_name='Hacked'");
    await s.user(f.u.custA);
    expect((await s.q("select * from public.customer_notes")).rows).toHaveLength(0);
  });
});
