import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "./harness";
import { fixtures, Session, type Fx } from "./helpers";

let db: PGlite;
let s: Session;
let f: Fx;
let zone: string;
let milk: string;
let dark: string;
let other: string;
beforeAll(async () => {
  db = await createDb();
  s = new Session(db);
}, 120_000);
beforeEach(async () => {
  await s.begin();
  f = await fixtures(s);
  await s.su();
  const one = async (sql: string, p: unknown[] = []) => (await s.q<{ id: string }>(sql, p)).rows[0].id;
  zone = await one("select id from public.delivery_zones limit 1");
  const shape = await one("insert into public.product_options (kind, name_en, name_ar) values ('SHAPE', 'Mini test', 'ميني') returning id");
  const piece = async (slug: string, en: string, ar: string, shapeId: string | null) => {
    const id = await one("insert into public.products (slug, shape_id) values ($1, $2) returning id", [slug, shapeId]);
    await s.q("insert into public.product_translations (product_id, locale, name) values ($1,'en',$2),($1,'ar',$3)", [id, en, ar]);
    const v = await one("insert into public.product_variants (product_id, sku, price) values ($1, $2, 10) returning id", [id, slug]);
    await s.q("update public.inventory set quantity = 5 where variant_id = $1", [v]);
    return id;
  };
  milk = await piece("milk-mini", "Milk mini", "ميني حليب", shape);
  dark = await piece("dark-mini", "Dark mini", "ميني دارك", shape);
  other = await piece("other-shape", "Other", "تاني", null);
  // The fixture product becomes a box of 4 filled from the mini shape.
  await s.q("update public.products set pieces = 4, mix_shape_ids = array[$2]::uuid[] where id = $1", [f.product, shape]);
  await s.q("update public.inventory set quantity = 3 where variant_id = $1", [f.variant]);
  await s.service();
});
afterEach(async () => {
  await s.rollback();
});

type Quote = { issues: { code: string }[]; lines: { qty: number; choices_en: string; choices_ar: string }[]; subtotal: number };
const box = (picks?: string[], qty = 1) => ({ variant_id: f.variant, qty, ...(picks ? { picks } : {}) });
const quote = async (items: unknown[]) => (await s.q<{ r: Quote }>("select public.compute_quote($1::jsonb, $2) r", [JSON.stringify(items), zone])).rows[0].r;

describe("mix box", () => {
  it("must be filled with exactly the right number of allowed pieces", async () => {
    for (const picks of [undefined, [], [milk, milk, dark], [milk, milk, dark, dark, dark], [milk, milk, dark, other], [milk, milk, dark, f.product]]) {
      const q = await quote([box(picks)]);
      expect(q.issues.map((i) => i.code), String(picks)).toContain("BOX_INCOMPLETE");
      expect(q.lines).toHaveLength(0);
    }
  });

  it("keeps different fillings as separate lines and merges identical ones", async () => {
    const q = await quote([box([milk, dark, milk, dark]), box([dark, dark, milk, milk]), box([milk, milk, milk, milk])]);
    expect(q.issues).toHaveLength(0);
    expect(q.lines.map((l) => l.qty).sort()).toEqual([1, 2]);
    expect(q.lines.find((l) => l.qty === 2)!.choices_en).toBe("Dark mini ×2, Milk mini ×2");
    expect(q.lines.find((l) => l.qty === 2)!.choices_ar).toBe("ميني دارك ×2، ميني حليب ×2");
    expect(q.subtotal).toBe(300);
  });

  it("counts all fillings against the same box stock", async () => {
    const q = await quote([box([milk, milk, milk, milk], 2), box([dark, dark, dark, dark], 2)]);
    expect(q.issues.map((i) => i.code)).toContain("INSUFFICIENT_STOCK");
  });

  it("writes what was chosen onto the order and takes the boxes out of stock", async () => {
    const r = (await s.q<{ r: { order_id: string } }>("select public.place_order($1::jsonb) r", [JSON.stringify({
      items: [box([milk, milk, dark, milk]), box([dark, dark, dark, dark])], zone_id: zone, name: "Sara Ahmed", phone: "+201001234567",
      address_line: "12 Nile St, Maadi", payment_method: "COD", locale: "ar",
    })])).rows[0].r;
    await s.su();
    const labels = (await s.q<{ variant_label: string }>("select variant_label from public.order_items where order_id = $1", [r.order_id])).rows.map((x) => x.variant_label).sort();
    expect(labels).toEqual(["ميني دارك ×1، ميني حليب ×3", "ميني دارك ×4"].sort());
    expect((await s.q<{ quantity: number }>("select quantity from public.inventory where variant_id = $1", [f.variant])).rows[0].quantity).toBe(1);
  });

  it("without a piece count takes two or more different kinds, once each", async () => {
    await s.su();
    await s.q("update public.products set pieces = null where id = $1", [f.product]);
    await s.service();
    for (const picks of [[milk], [milk, milk], [milk, dark, dark], [milk, other]]) {
      expect((await quote([box(picks)])).issues.map((i) => i.code), String(picks)).toContain("BOX_INCOMPLETE");
    }
    const q = await quote([box([milk, dark])]);
    expect(q.issues).toHaveLength(0);
    expect(q.lines[0].choices_ar).toBe("ميني دارك، ميني حليب");
  });

  it("refuses a kind that has run out", async () => {
    await s.su();
    await s.q("select public.set_stock(v.id, 0) from public.product_variants v where v.product_id = $1", [dark]);
    await s.service();
    expect((await quote([box([milk, milk, dark, dark])])).issues.map((i) => i.code)).toContain("BOX_INCOMPLETE");
    expect((await quote([box([milk, milk, milk, milk])])).issues).toHaveLength(0);
  });
});

describe("setting the quantity", () => {
  const have = async () => (await s.q<{ quantity: number }>("select quantity from public.inventory where variant_id = $1", [f.variant])).rows[0].quantity;
  it("lets stock managers set any number, records the movement, and nobody else", async () => {
    const set = "select public.set_stock($1, $2)";
    await s.anon();
    await s.denied(set, [f.variant, 0]);
    await s.user(f.u.support);
    await s.denied(set, [f.variant, 0]);
    await s.user(f.u.inventory);
    await s.denied(set, [f.variant, -1]);
    await s.q(set, [f.variant, 0]);
    await s.q(set, [f.variant, 0]);   // same number again: nothing to record
    await s.su();
    expect(await have()).toBe(0);
    expect((await s.q("select 1 from public.inventory_movements where variant_id = $1 and new_quantity = 0", [f.variant])).rows).toHaveLength(1);
    await s.user(f.u.inventory);
    await s.q(set, [f.variant, 25]);
    await s.su();
    expect(await have()).toBe(25);
  });
});
