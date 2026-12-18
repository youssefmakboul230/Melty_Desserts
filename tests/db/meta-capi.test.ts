import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "./harness";
import { fixtures, Session, type Fx } from "./helpers";

let db: PGlite;
let s: Session;
let f: Fx;
let zone: string;
beforeAll(async () => { db = await createDb(); s = new Session(db); }, 120_000);
beforeEach(async () => {
  await s.begin();
  f = await fixtures(s);
  await s.su();
  zone = (await s.q<{ id: string }>("select id from public.delivery_zones limit 1")).rows[0].id;
  await s.q("update public.inventory set quantity = 50 where variant_id = $1", [f.variant]);
});
afterEach(async () => { await s.rollback(); });

const place = async (method: "COD" | "INSTAPAY") => {
  await s.service();
  const p = { items: [{ variant_id: f.variant, qty: 1 }], zone_id: zone, name: "Sara Ahmed", phone: "+201001234567", address_line: "12 Nile St, Maadi", payment_method: method, locale: "en" };
  return (await s.q<{ r: { order_id: string; order_number: string } }>("select public.place_order($1::jsonb) r", [JSON.stringify(p)])).rows[0].r;
};
const events = async (id: string) => { await s.su(); return (await s.q<{ event_id: string; status: string; event_name: string }>("select * from public.meta_events where order_id = $1", [id])).rows; };

describe("Meta Purchase outbox", () => {
  it("Cash on Delivery: exactly one Purchase when the order is created, with a stable event id", async () => {
    const o = await place("COD");
    const rows = await events(o.order_id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ event_name: "Purchase", status: "PENDING", event_id: `purchase_${o.order_number}` });
  });

  it("status changes after creation never add a second Purchase", async () => {
    const o = await place("COD");
    await s.su();
    for (const st of ["PREPARING", "READY_FOR_DELIVERY", "OUT_FOR_DELIVERY", "DELIVERED"]) await s.q("update public.orders set status = $2 where id = $1", [o.order_id, st]);
    expect(await events(o.order_id)).toHaveLength(1);
  });

  it("InstaPay: nothing on creation or on a receipt upload; one Purchase when staff confirm the payment", async () => {
    const o = await place("INSTAPAY");
    expect(await events(o.order_id)).toHaveLength(0);
    await s.service();
    await s.q("select public.record_payment_proof($1,'WEBSITE','p','image/png',1,$2,null)", [o.order_id, "c".repeat(64)]);
    expect(await events(o.order_id)).toHaveLength(0);
    await s.user(f.u.finance);
    await s.q("select public.verify_payment($1,'CONFIRMED',null)", [o.order_id]);
    const rows = await events(o.order_id);
    expect(rows).toHaveLength(1);
    expect(rows[0].event_id).toBe(`purchase_${o.order_number}`);
    await s.su();
    await s.q("update public.orders set status = 'PREPARING' where id = $1", [o.order_id]);
    expect(await events(o.order_id)).toHaveLength(1);
  });

  it("a rejected InstaPay proof is not a purchase", async () => {
    const o = await place("INSTAPAY");
    await s.service();
    await s.q("select public.record_payment_proof($1,'WEBSITE','p','image/png',1,$2,null)", [o.order_id, "d".repeat(64)]);
    await s.user(f.u.finance);
    await s.q("select public.verify_payment($1,'REJECTED','not a transfer')", [o.order_id]);
    expect(await events(o.order_id)).toHaveLength(0);
  });

  it("the same order cannot be enqueued twice even by hand", async () => {
    const o = await place("COD");
    await s.su();
    await s.denied("insert into public.meta_events (order_id, event_name, event_id) values ($1, 'Purchase', 'another_id_1')", [o.order_id]);
  });
});

describe("claiming, retrying and privacy", () => {
  it("two workers never take the same event; a finished one is not claimed again", async () => {
    const o = await place("COD");
    await s.service();
    const first = (await s.q("select * from public.claim_meta_events(10)")).rows;
    expect(first).toHaveLength(1);
    expect((await s.q("select * from public.claim_meta_events(10)")).rows).toHaveLength(0);
    await s.q("select public.finish_meta_event($1, 'SENT')", [(first[0] as { id: string }).id]);
    expect((await s.q("select * from public.claim_meta_events(10)")).rows).toHaveLength(0);
    expect((await events(o.order_id))[0].status).toBe("SENT");
  });

  it("a failed send is retried later, and gives up after 5 attempts", async () => {
    const o = await place("COD");
    for (let i = 1; i <= 5; i++) {
      await s.su();
      await s.q("update public.meta_events set next_attempt_at = null where order_id = $1", [o.order_id]);
      await s.service();
      const got = (await s.q<{ id: string }>("select * from public.claim_meta_events(10)")).rows;
      expect(got).toHaveLength(1);
      await s.q("select public.finish_meta_event($1, 'RETRY', 'http_500')", [got[0].id]);
    }
    const row = (await events(o.order_id))[0];
    expect(row.status).toBe("FAILED");
    await s.su();
    await s.q("update public.meta_events set next_attempt_at = null where order_id = $1", [o.order_id]);
    await s.service();
    expect((await s.q("select * from public.claim_meta_events(10)")).rows).toHaveLength(0);
  });

  it("IP and browser are wiped once the event is delivered", async () => {
    const o = await place("COD");
    await s.service();
    await s.q("insert into public.order_tracking_context (order_id, consent, fbp, client_ip, client_user_agent) values ($1, true, 'fb.1.1.1', '1.2.3.4', 'UA')", [o.order_id]);
    const got = (await s.q<{ id: string }>("select * from public.claim_meta_events(10)")).rows;
    await s.q("select public.finish_meta_event($1, 'SENT')", [got[0].id]);
    const c = (await s.q<{ client_ip: string | null; client_user_agent: string | null; fbp: string }>("select * from public.order_tracking_context where order_id = $1", [o.order_id])).rows[0];
    expect(c.client_ip).toBeNull();
    expect(c.client_user_agent).toBeNull();
    expect(c.fbp).toBe("fb.1.1.1");
  });

  it("only the server can read or use any of it", async () => {
    const o = await place("COD");
    for (const who of ["anon", "customer", "orders"] as const) {
      if (who === "anon") await s.anon(); else await s.user(who === "customer" ? f.u.custA : f.u.orders);
      await s.denied("select * from public.meta_events");
      await s.denied("select * from public.order_tracking_context");
      await s.denied("select * from public.claim_meta_events(5)");
      await s.denied("select public.finish_meta_event($1, 'SENT')", [o.order_id]);
    }
  });

  it("the sender gets the real order total and items from the database", async () => {
    const o = await place("COD");
    await s.service();
    await s.q("select public.save_order_tracking($1, true, 'fb.1.2.3', null, '9.9.9.9', 'UA', 'https://x.test/en/checkout')", [o.order_id]);
    await s.q("select public.save_order_tracking($1, false, 'other', null, null, null, null)", [o.order_id]);   // second call must not overwrite
    const id = (await s.q<{ id: string }>("select id from public.meta_events where order_id = $1", [o.order_id])).rows[0].id;
    const p = (await s.q<{ p: { order: { total: number; number: string }; items: { qty: number }[]; ctx: { consent: boolean; fbp: string } } }>("select public.meta_event_payload($1) p", [id])).rows[0].p;
    expect(Number(p.order.total)).toBe(130);
    expect(p.items).toHaveLength(1);
    expect(p.ctx).toMatchObject({ consent: true, fbp: "fb.1.2.3" });
  });
});
