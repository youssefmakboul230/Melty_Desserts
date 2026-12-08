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
  await s.su();
  zone = (await s.q<{ id: string }>("select id from public.delivery_zones where name_en = 'Cairo' limit 1")).rows[0].id;
  await s.q("update public.inventory set quantity = 50 where variant_id = $1", [f.variant]);
});
afterEach(async () => {
  await s.rollback();
});

const input = (o: Record<string, unknown> = {}) => JSON.stringify({
  items: [{ variant_id: f.variant, qty: 1 }], zone_id: zone, name: "Phone Caller", phone: "+201001230000", address_line: "5 Tahrir St", payment_method: "COD", locale: "ar", ...o,
});
const place = async (o: Record<string, unknown> = {}) => {
  await s.service();
  const r = (await s.q<{ r: { order_id: string } }>("select public.place_order($1::jsonb) r", [input(o)])).rows[0].r;
  await s.su();
  return (await s.q<{ id: string; source: string; status: string; total: string }>("select * from public.orders where id = $1", [r.order_id])).rows[0];
};

describe("orders entered by staff", () => {
  it("are marked with their source and the person who entered them, and reserve stock", async () => {
    const phone = await place({ staff_id: f.u.orders });
    const chat = await place({ staff_id: f.u.admin, source: "WHATSAPP", phone: "+201001230001" });
    expect([phone.source, phone.status, chat.source]).toEqual(["ADMIN", "CONFIRMED", "WHATSAPP"]);
    const note = await s.q<{ created_by: string }>("select created_by from public.order_notes where order_id = $1", [phone.id]);
    expect(note.rows[0].created_by).toBe(f.u.orders);
    expect((await s.q<{ quantity: number }>("select quantity from public.inventory where variant_id = $1", [f.variant])).rows[0].quantity).toBe(48);
  });

  it("can be recorded while the website is closed and are not limited per phone", async () => {
    await s.su();
    await s.q("insert into public.business_settings (key, value) values ('store_availability', '{\"open\": false}') on conflict (key) do update set value = excluded.value");
    for (let i = 0; i < 7; i++) await place({ staff_id: f.u.orders });
    await s.service();
    expect(await s.denied("select public.place_order($1::jsonb)", [input()])).toMatch(/STORE_CLOSED/);
  });

  it("are refused for people without the permission; the website cannot claim another source", async () => {
    await s.service();
    for (const who of [f.u.finance, f.u.support, f.u.custA]) expect(await s.denied("select public.place_order($1::jsonb)", [input({ staff_id: who })])).toMatch(/forbidden/);
    expect((await place({ source: "ADMIN" })).source).toBe("WEBSITE");
    await s.user(f.u.orders);
    await s.denied("select public.place_order($1::jsonb)", [input({ staff_id: f.u.orders })]);
  });
});
