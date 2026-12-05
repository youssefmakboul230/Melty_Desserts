import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createDb } from "./harness";

const read = (f: string) => readFileSync(path.resolve(__dirname, "../../supabase", f), "utf8");

describe("demo seed data", () => {
  it("seeds only clearly-marked demo items, then can be removed completely", async () => {
    const db = await createDb();
    await db.exec(read("seed.dev.sql"));
    const names = (await db.query<{ name: string }>("select name from public.product_translations")).rows.map((r) => r.name);
    expect(names.length).toBe(16);
    expect(names.every((n) => /\(Demo\)|\(تجريبي\)/.test(n))).toBe(true);
    const bad = (await db.query("select 1 from public.product_variants where sku not like 'DEMO-%'")).rows;
    expect(bad).toEqual([]);
    // no invented allergen/ingredient data
    expect((await db.query("select 1 from public.product_translations where ingredients is not null or allergens is not null")).rows).toEqual([]);
    // inventory states exist for testing: out of stock, low stock, plenty
    const q = (await db.query<{ quantity: number }>("select quantity from public.inventory order by quantity")).rows.map((r) => r.quantity);
    expect(q[0]).toBe(0);
    expect(q).toContain(3);

    await db.exec(read("remove_demo_data.sql"));
    for (const t of ["products", "product_variants", "categories", "inventory"]) {
      expect((await db.query<{ n: number }>(`select count(*)::int n from public.${t}`)).rows[0].n, t).toBe(0);
    }
  }, 120_000);

  it("removal refuses when a demo product has orders", async () => {
    const db = await createDb();
    await db.exec(read("seed.dev.sql"));
    await db.exec(`
      insert into auth.users (id) values ('00000000-0000-4000-8000-0000000000bb');
      insert into public.customers (id, full_name, phone) values ('00000000-0000-4000-8000-0000000000cc','A','0100000000');
      insert into public.orders (id, customer_id, status, payment_method, customer_name, phone, delivery_zone_name, address_line, subtotal, delivery_fee, total)
        values ('00000000-0000-4000-8000-0000000000dd','00000000-0000-4000-8000-0000000000cc','CONFIRMED','COD','A','0100000','Z','x',180,0,180);
      insert into public.order_items (order_id, variant_id, product_id, product_name_en, sku, unit_price, quantity, line_total)
        select '00000000-0000-4000-8000-0000000000dd', v.id, v.product_id, 'x', v.sku, 180, 1, 180 from public.product_variants v where v.sku='DEMO-DH-250';`);
    await expect(db.exec(read("remove_demo_data.sql"))).rejects.toThrow(/appear in orders/);
  }, 120_000);
});
