import { readFileSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "./harness";
import { fixtures, Session } from "./helpers";

const seed = readFileSync("supabase/seed_gift_boxes.sql", "utf8");

let db: PGlite;
let s: Session;
let zone: string;
beforeAll(async () => { db = await createDb(); s = new Session(db); }, 120_000);
beforeEach(async () => {
  await s.begin();
  await fixtures(s);
  await s.su();
  zone = (await s.q<{ id: string }>("select id from public.delivery_zones limit 1")).rows[0].id;
  await db.exec("insert into public.products (slug) values ('milk-hearts'), ('dark-roses')");     // the empty placeholders the seed replaces
  await db.exec("insert into public.product_variants (product_id, sku, price) select id, 'OLD-' || slug, 0 from public.products where slug in ('milk-hearts', 'dark-roses')");
  await db.exec("update public.inventory set quantity = 100 where variant_id in (select id from public.product_variants where sku like 'OLD-%')");     // leaves stock history, like production
  await db.exec(seed);
});
afterEach(async () => { await s.rollback(); });

type Quote = { issues: { code: string }[]; lines: { choices_en: string; qty: number; unit_price: number }[] };
const quote = async (items: unknown[]) => { await s.service(); return (await s.q<{ r: Quote }>("select public.compute_quote($1::jsonb, $2) r", [JSON.stringify(items), zone])).rows[0].r; };
const variantOf = async (slug: string) => (await s.q<{ id: string }>("select v.id from public.product_variants v join public.products p on p.id = v.product_id where p.slug = $1", [slug])).rows[0].id;
const choice = async (set: "md" | "w", k: string) => (await s.q<{ id: string }>("select id from public.products where slug = $1", [`box-choice-${set}-${k}`])).rows[0]?.id;

describe("gift boxes", () => {
  it("nine boxes of 12, in the gift-boxes category, each with a price and stock", async () => {
    const r = await s.q<{ slug: string; pieces: number; price: string; qty: number; cat: string }>(
      `select p.slug, p.pieces, v.price::text, i.quantity qty, c.slug cat from public.products p
         join public.product_variants v on v.product_id = p.id join public.inventory i on i.variant_id = v.id
         join public.product_categories pc on pc.product_id = p.id join public.categories c on c.id = pc.category_id
        where p.slug ~ '^(milk|white|dark)-(hearts|roses|squares)-box$' order by 1`);
    expect(r.rows).toHaveLength(9);
    for (const b of r.rows) expect(b).toMatchObject({ pieces: 12, cat: "gift-boxes", qty: 100 });
    expect(r.rows.every((b) => Number(b.price) > 0)).toBe(true);
  });

  it("running the seed twice changes nothing", async () => {
    const before = await s.q<{ n: number }>("select count(*)::int n from public.products");
    await db.exec(seed);
    expect((await s.q<{ n: number }>("select count(*)::int n from public.products")).rows[0].n).toBe(before.rows[0].n);
  });

  it("the old empty hearts/roses/squares placeholders are archived, not shown", async () => {
    const r = await s.q<{ status: string }>("select status from public.products where slug in ('milk-hearts','dark-roses')");
    expect(r.rows.map((x) => x.status)).toEqual(["ARCHIVED", "ARCHIVED"]);
  });

  it("filling choices are hidden components and cannot be bought on their own", async () => {
    const hidden = await s.q<{ n: number }>("select count(*)::int n from public.products where slug like 'box-choice-%' and is_component");
    expect(hidden.rows[0].n).toBe(10);                       // 6 for milk/dark + 4 for white
    const q = await quote([{ variant_id: await variantOf("box-choice-md-almond"), qty: 1 }]);
    expect(q.issues.map((i) => i.code)).toContain("UNAVAILABLE");
  });

  it("a milk box accepts any 12 of the six fillings and records the choice", async () => {
    const box = await variantOf("milk-hearts-box");
    const picks = [await choice("md", "almond"), await choice("md", "almond"), await choice("md", "almond"), await choice("md", "hazelnut"), await choice("md", "hazelnut"), await choice("md", "plain"),
      await choice("md", "caramel"), await choice("md", "caramel"), await choice("md", "almond-cream"), await choice("md", "almond-cream"), await choice("md", "condensed-milk"), await choice("md", "condensed-milk")];
    const q = await quote([{ variant_id: box, qty: 1, picks }]);
    expect(q.issues).toEqual([]);
    expect(q.lines[0].choices_en).toContain("Almond ×3");
    expect(q.lines[0].choices_en).toContain("Condensed milk ×2");
  });

  it("a white box has no caramel or condensed milk, and a box must be exactly 12", async () => {
    const box = await variantOf("white-roses-box");
    expect(await choice("w", "caramel")).toBeUndefined();
    const ok = Array(12).fill(await choice("w", "almond"));
    expect((await quote([{ variant_id: box, qty: 1, picks: ok }])).issues).toEqual([]);
    const withMilkSet = [...Array(11).fill(await choice("w", "almond")), await choice("md", "caramel")];
    expect((await quote([{ variant_id: box, qty: 1, picks: withMilkSet }])).issues.map((i) => i.code)).toContain("BOX_INCOMPLETE");
    expect((await quote([{ variant_id: box, qty: 1, picks: ok.slice(0, 11) }])).issues.map((i) => i.code)).toContain("BOX_INCOMPLETE");
  });
});

describe("mix box", () => {
  const mixSeed = readFileSync("supabase/seed_mix_box.sql", "utf8");
  const pick = async (shape: string, choc: string, k: string) => (await s.q<{ id: string }>("select id from public.products where slug = $1", [`mix-${shape}-${choc}-${k}`])).rows[0]?.id;

  beforeEach(async () => { await db.exec(mixSeed); });

  it("one box of 12 with 48 hidden choices (white has no caramel or condensed milk); running it twice changes nothing", async () => {
    const n = async () => (await s.q<{ n: number }>("select count(*)::int n from public.products where slug like 'mix-%'")).rows[0].n;
    expect(await n()).toBe(49);
    await db.exec(mixSeed);
    expect(await n()).toBe(49);
    expect(await pick("hearts", "white", "caramel")).toBeUndefined();
    expect(await pick("roses", "milk", "condensed-milk")).toBeDefined();
  });

  it("accepts any mix of shapes, chocolates and fillings, and names them in the order line", async () => {
    const box = await variantOf("mix-box");
    const picks = [await pick("roses", "milk", "almond"), await pick("roses", "milk", "almond"), await pick("hearts", "dark", "caramel"), await pick("squares", "white", "hazelnut"),
      ...Array(8).fill(await pick("hearts", "white", "plain"))];
    const q = await quote([{ variant_id: box, qty: 1, picks }]);
    expect(q.issues).toEqual([]);
    expect(q.lines[0].choices_en).toContain("Milk Roses – Almond ×2");
    expect(q.lines[0].choices_en).toContain("Dark Hearts – Caramel ×1");
  });

  it("must be exactly 12, and the other boxes do not accept mix choices", async () => {
    const box = await variantOf("mix-box");
    const one = await pick("roses", "milk", "almond");
    expect((await quote([{ variant_id: box, qty: 1, picks: Array(11).fill(one) }])).issues.map((i) => i.code)).toContain("BOX_INCOMPLETE");
    const milkBox = await variantOf("milk-hearts-box");
    expect((await quote([{ variant_id: milkBox, qty: 1, picks: Array(12).fill(one) }])).issues.map((i) => i.code)).toContain("BOX_INCOMPLETE");
  });
});

describe("one mix box per shape", () => {
  const SHAPES = ["hearts", "roses", "squares"];
  const mixSeed = readFileSync("supabase/seed_mix_box.sql", "utf8");
  const splitSeed = readFileSync("supabase/seed_mix_boxes_by_shape.sql", "utf8");
  const pick = async (shape: string, choc: string, k: string) => (await s.q<{ id: string }>("select id from public.products where slug = $1", [`mix-${shape}-${choc}-${k}`])).rows[0]?.id;
  const order = async (variant: string, picks: string[]) => {
    await s.service();
    const r = (await s.q<{ r: { order_id: string } }>("select public.place_order($1::jsonb) r", [JSON.stringify({
      items: [{ variant_id: variant, qty: 1, picks }], zone_id: zone, name: "Sara Ahmed", phone: "+201001234567", address_line: "12 Nile St", payment_method: "COD", locale: "ar" })])).rows[0].r;
    await s.su();
    return r.order_id;
  };
  const orders = async () => JSON.stringify((await s.q("select to_jsonb(o) o, (select jsonb_agg(to_jsonb(i) order by i.id) from public.order_items i where i.order_id = o.id) items from public.orders o order by o.id")).rows);

  beforeEach(async () => {
    await db.exec(mixSeed);
    await db.exec("update public.product_variants set price = 260 where sku = 'MD-BOX-MIX'; insert into public.variant_costs (variant_id, cost) select id, 150 from public.product_variants where sku = 'MD-BOX-MIX'");
  });

  it("replaces the old box with three, at its price and cost, and running it twice changes nothing", async () => {
    const view = async () => (await s.q(`select p.slug, p.status, p.pieces, v.price::int price, c.cost::int cost, i.quantity qty, count(distinct o.id)::int choices, count(distinct g.id)::int photos
      from public.products p join public.product_variants v on v.product_id = p.id join public.inventory i on i.variant_id = v.id left join public.variant_costs c on c.variant_id = v.id
      left join public.products o on o.is_component and o.shape_id = any (p.mix_shape_ids) left join public.product_images g on g.product_id = p.id
      where p.slug ~ '^mix-([a-z]+-)?box$' group by 1, 2, 3, 4, 5, 6 order by 1`)).rows;
    await db.exec(splitSeed);
    const first = await view();
    expect(first).toEqual([{ slug: "mix-box", status: "INACTIVE", pieces: 12, price: 260, cost: 150, qty: 100, choices: 48, photos: 0 },
      ...SHAPES.map((k) => ({ slug: `mix-${k}-box`, status: "ACTIVE", pieces: 12, price: 260, cost: 150, qty: 100, choices: 16, photos: 1 }))].sort((a, b) => a.slug.localeCompare(b.slug)));
    await db.exec(splitSeed);
    expect(await view()).toEqual(first);
  });

  it("each box takes every chocolate of its own shape and refuses the other shapes", async () => {
    await db.exec(splitSeed);
    const shown = (await s.q<{ name: string }>("select o.name_en as name from public.products p join public.product_options o on o.id = p.shape_id where p.slug ~ '^mix-[a-z]+-box$' order by p.display_order")).rows;
    expect(shown.map((x) => x.name)).toEqual(["Hearts", "Roses", "Squares"]);      // the shape filter of the shop finds them
    for (const k of SHAPES) {
      const box = await variantOf(`mix-${k}-box`);
      const own = [...Array(4).fill(await pick(k, "milk", "caramel")), ...Array(4).fill(await pick(k, "dark", "almond")), ...Array(4).fill(await pick(k, "white", "plain"))];
      expect((await quote([{ variant_id: box, qty: 1, picks: own }])).issues, k).toEqual([]);
      const other = await pick(SHAPES[(SHAPES.indexOf(k) + 1) % 3], "milk", "almond");
      expect((await quote([{ variant_id: box, qty: 1, picks: [...own.slice(1), other] }])).issues.map((i) => i.code), k).toContain("BOX_INCOMPLETE");
    }
  });

  it("leaves placed orders exactly as they were, and stops selling the old box", async () => {
    const old = await variantOf("mix-box");
    const picks = [...Array(6).fill(await pick("hearts", "milk", "almond")), ...Array(6).fill(await pick("roses", "dark", "caramel"))];
    await order(old, picks);
    const before = await orders();
    await db.exec(splitSeed);
    expect(await orders()).toBe(before);
    expect((await quote([{ variant_id: old, qty: 1, picks }])).issues.map((i) => i.code)).toContain("UNAVAILABLE");
  });

  it("can still change the quantity of the old box on an open order", async () => {
    const id = await order(await variantOf("mix-box"), Array(12).fill(await pick("hearts", "milk", "almond")));
    await db.exec(splitSeed);
    const item = (await s.q<{ id: string }>("select id from public.order_items where order_id = $1", [id])).rows[0].id;
    await s.service();
    await s.q("select public.edit_order_items($1, $2::jsonb, '[]'::jsonb)", [id, JSON.stringify([{ item_id: item, qty: 2 }])]);
    await s.su();
    expect((await s.q<{ quantity: number }>("select quantity from public.order_items where id = $1", [item])).rows[0].quantity).toBe(2);
  });
});
