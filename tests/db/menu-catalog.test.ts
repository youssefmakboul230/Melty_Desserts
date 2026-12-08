import { readFileSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "./harness";
import { fixtures, Session, type Fx } from "./helpers";

const seed = readFileSync("supabase/seed_catalog.sql", "utf8");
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
});
afterEach(async () => {
  await s.rollback();
});

const count = async (sql: string) => Number((await s.q<{ n: string }>(sql)).rows[0].n);

describe("real menu", () => {
  it("seeds the stated products without prices or weights, and running it twice changes nothing", async () => {
    const before = await count("select count(*) n from public.products");
    await db.exec(seed);
    await db.exec(seed);
    expect((await count("select count(*) n from public.products")) - before).toBe(22);
    expect(await count("select count(*) n from public.categories where slug in ('chocolates','cookie-pops','candy','dried-fruits','gift-boxes')")).toBe(5);
    expect(await count("select count(*) n from public.product_variants where sku like 'MD-%-BAR' and (price <> 0 or weight_grams is not null)")).toBe(0);
    // White chocolate comes with almond cream only.
    expect(await count(`select count(*) n from public.products p join public.product_options c on c.id = p.chocolate_id join public.product_options f on f.id = p.filling_id
      where c.name_en = 'White' and f.name_en <> 'Almond cream'`)).toBe(0);
  });

  it("never sells a size that has no price", async () => {
    await s.q("update public.inventory set quantity = 10 where variant_id = $1", [f.variant]);
    await s.q("update public.product_variants set price = 0, sale_price = null where id = $1", [f.variant]);
    await s.service();
    const quote = (await s.q<{ r: { issues: { code: string }[]; lines: unknown[] } }>(
      "select public.compute_quote($1::jsonb, null) r", [JSON.stringify([{ variant_id: f.variant, qty: 1 }])])).rows[0].r;
    expect(quote.issues.map((i) => i.code)).toContain("UNAVAILABLE");
    expect(quote.lines).toHaveLength(0);
  });

  it("lets visitors read the lists and only catalogue managers change them", async () => {
    const add = "insert into public.product_options (kind, name_en, name_ar) values ('FILLING', 'Pistachio test', 'فستق')";
    await s.anon();
    await s.q("select * from public.product_options");
    await s.denied(add);
    await s.user(f.u.support);
    await s.denied(add);
    await s.user(f.u.admin);
    expect((await s.q(add)).count).toBe(1);
  });
});
