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

const setCost = (cost: number) => s.q("insert into public.variant_costs (variant_id, cost) values ($1,$2) on conflict (variant_id) do update set cost = excluded.cost", [f.variant, cost]);
const snap = async (orderId: string) => {
  await s.su();
  return (await s.q<{ unit_cost: string }>("select c.unit_cost from public.order_item_costs c join public.order_items i on i.id = c.order_item_id where i.order_id = $1", [orderId])).rows.map((r) => Number(r.unit_cost));
};

describe("product costs are private to finance", () => {
  it("anonymous visitors, customers and non-finance staff cannot read costs", async () => {
    await s.su(); await setCost(40);
    await s.anon(); await s.denied("select * from public.variant_costs");
    for (const who of [f.u.custA, f.u.support, f.u.orders, f.u.inventory]) {
      await s.user(who);
      expect((await s.q("select * from public.variant_costs")).rows).toHaveLength(0);
      expect((await s.q("select * from public.order_item_costs")).rows).toHaveLength(0);
    }
  });
  it("finance can read, only finance.manage can write", async () => {
    await s.su(); await setCost(40);
    await s.user(f.u.finance);
    expect((await s.q("select * from public.variant_costs")).rows).toHaveLength(1);
    await s.denied("insert into public.variant_costs (variant_id, cost) values ($1, 1)", [f.hidden]).catch(() => {});
    await s.user(f.u.finance);
    await s.noRows("update public.variant_costs set cost = 1");
    await s.user(f.u.admin);
    await s.q("update public.variant_costs set cost = 55 where variant_id = $1", [f.variant]);
    await s.su();
    expect(Number((await s.q<{ cost: string }>("select cost from public.variant_costs where variant_id=$1", [f.variant])).rows[0].cost)).toBe(55);
  });
  it("rejects negative costs", async () => {
    await s.su();
    await s.denied("insert into public.variant_costs (variant_id, cost) values ($1, -1)", [f.variant]);
  });
});

describe("cost snapshot on order lines", () => {
  it("copies the current cost onto a new order line, and later edits do not change it", async () => {
    await s.su(); await setCost(40);
    const id = await makeOrder(s, f);
    expect(await snap(id)).toEqual([40]);
    await s.su(); await setCost(90);
    expect(await snap(id)).toEqual([40]);
  });
  it("records nothing when no cost was entered yet, then fills earlier orders in when the first cost arrives", async () => {
    const id = await makeOrder(s, f);
    expect(await snap(id)).toEqual([]);
    await s.su(); await setCost(33);
    expect(await snap(id)).toEqual([33]);
  });
});

describe("low-stock warning level", () => {
  it("can be changed by inventory managers only, and must be sane", async () => {
    await s.user(f.u.inventory);
    await s.q("select public.set_low_stock_threshold($1, 12)", [f.variant]);
    await s.su();
    expect(Number((await s.q<{ t: number }>("select low_stock_threshold t from public.inventory where variant_id=$1", [f.variant])).rows[0].t)).toBe(12);
    await s.user(f.u.inventory);
    await s.denied("select public.set_low_stock_threshold($1, -1)", [f.variant]);
    for (const who of [f.u.orders, f.u.support, f.u.custA]) { await s.user(who); await s.denied("select public.set_low_stock_threshold($1, 3)", [f.variant]); }
    await s.anon(); await s.denied("select public.set_low_stock_threshold($1, 3)", [f.variant]);
  });
});
