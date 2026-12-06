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
  zone = (await s.q<{ id: string }>("select id from public.delivery_zones limit 1")).rows[0].id;      // Cairo, fee 30
  await s.q("update public.inventory set quantity = 10 where variant_id = $1", [f.variant]);
});
afterEach(async () => {
  await s.rollback();
});

const base = (o: Record<string, unknown> = {}) => ({
  items: [{ variant_id: f.variant, qty: 2 }], zone_id: zone, name: "Sara Ahmed", phone: "+201001234567", address_line: "12 Nile St, Maadi",
  payment_method: "COD", locale: "en", ...o,
});
const place = async (o: Record<string, unknown> = {}) => (await s.q<{ r: Record<string, unknown> }>("select public.place_order($1::jsonb) r", [JSON.stringify(base(o))])).rows[0].r;
const orderOf = async (id: unknown) => (await s.q<Record<string, unknown>>("select * from public.orders where id = $1", [id])).rows[0];
const stock = async () => (await s.q<{ quantity: number }>("select quantity from public.inventory where variant_id = $1", [f.variant])).rows[0].quantity;
const quote = async (items: unknown, z: unknown = zone, code: string | null = null) =>
  (await s.q<{ r: { issues: { code: string }[]; subtotal: number; delivery_fee: number; discount: number; total: number } }>("select public.compute_quote($1::jsonb, $2, $3) r", [JSON.stringify(items), z, code])).rows[0].r;

describe("who may call the checkout functions", () => {
  it("only the service role can quote or place orders; customers and anon cannot", async () => {
    for (const who of ["anon", "customer"] as const) {
      if (who === "anon") await s.anon(); else await s.user(f.u.custA);
      await s.denied("select public.place_order($1::jsonb)", [JSON.stringify(base())]);
      await s.denied("select public.compute_quote($1::jsonb, $2, null)", [JSON.stringify(base().items), zone]);
      await s.denied("select public.record_payment_proof($1, 'WEBSITE', 'x', 'image/png', 10, 'abc', null)", [f.customerA]);
    }
  });
});

describe("pricing is decided by the database (never by the browser)", () => {
  it("prices from the catalog, adds delivery, ignores any price sent by the client", async () => {
    await s.service();
    const r = await place({ items: [{ variant_id: f.variant, qty: 2, price: 1, unit_price: 0.01 }], total: 1 });
    const o = await orderOf(r.order_id);
    expect(Number(o.subtotal)).toBe(200);
    expect(Number(o.delivery_fee)).toBe(30);
    expect(Number(o.total)).toBe(230);
  });
  it("uses the sale price when it is a real discount", async () => {
    await s.su();
    await s.q("update public.product_variants set sale_price = 80 where id = $1", [f.variant]);
    await s.service();
    expect((await quote([{ variant_id: f.variant, qty: 1 }])).subtotal).toBe(80);
  });
  it("free delivery above the zone threshold", async () => {
    await s.su();
    await s.q("update public.delivery_zones set free_delivery_threshold = 200 where id = $1", [zone]);
    await s.service();
    expect((await quote([{ variant_id: f.variant, qty: 1 }])).delivery_fee).toBe(30);
    expect((await quote([{ variant_id: f.variant, qty: 2 }])).delivery_fee).toBe(0);
  });
  it("duplicate lines of the same variant are merged", async () => {
    await s.service();
    const q = await quote([{ variant_id: f.variant, qty: 1 }, { variant_id: f.variant, qty: 2 }]);
    expect(q.subtotal).toBe(300);
  });
  it("reports problems instead of pricing them: unknown/hidden variants, stock, quantity, zone", async () => {
    await s.su();
    const hiddenVariant = (await s.q<{ id: string }>("select id from public.product_variants where sku='SKU-H'")).rows[0].id;
    await s.service();
    const codes = async (items: unknown, z: unknown = zone) => (await quote(items, z)).issues.map((i) => i.code);
    expect(await codes([{ variant_id: hiddenVariant, qty: 1 }])).toContain("UNAVAILABLE");
    expect(await codes([{ variant_id: "00000000-0000-4000-8000-00000000ffff", qty: 1 }])).toContain("UNAVAILABLE");
    expect(await codes([{ variant_id: f.variant, qty: 11 }])).toContain("INSUFFICIENT_STOCK");
    expect(await codes([{ variant_id: f.variant, qty: 0 }])).toContain("QTY_LIMIT");
    expect(await codes([{ variant_id: f.variant, qty: 1 }], null)).toContain("ZONE_REQUIRED");
    expect(await codes([{ variant_id: f.variant, qty: 1 }], "00000000-0000-4000-8000-00000000eeee")).toContain("ZONE_INVALID");
    await s.denied("select public.compute_quote('[]'::jsonb, $1, null)", [zone]);
  });
  it("an inactive zone cannot be used", async () => {
    await s.su();
    await s.q("update public.delivery_zones set is_active = false where id = $1", [zone]);
    await s.service();
    expect((await quote([{ variant_id: f.variant, qty: 1 }])).issues.map((i) => i.code)).toContain("ZONE_INVALID");
  });
});

describe("discount codes", () => {
  const mk = async (sql: string) => { await s.su(); await s.db.exec(sql); await s.service(); };
  it("percent code with cap, minimum and usage limit", async () => {
    await mk("insert into public.discount_codes (code, kind, value, max_discount, min_subtotal, max_uses) values ('SAVE10','PERCENT',10,15,150,1)");
    expect((await quote([{ variant_id: f.variant, qty: 1 }], zone, "save10")).issues.map((i) => i.code)).toEqual(["CODE_MIN_SUBTOTAL"]);
    const q = await quote([{ variant_id: f.variant, qty: 3 }], zone, "SAVE10");
    expect(q.discount).toBe(15);                 // 10% of 300 = 30, capped at 15
    expect(q.total).toBe(300 + 30 - 15);
    const r = await place({ items: [{ variant_id: f.variant, qty: 3 }], code: "SAVE10" });
    expect(Number((await orderOf(r.order_id)).discount)).toBe(15);
    expect((await s.q<{ uses: number }>("select uses from public.discount_codes where code='SAVE10'")).rows[0].uses).toBe(1);
    // exhausted
    expect((await quote([{ variant_id: f.variant, qty: 3 }], zone, "SAVE10")).issues.map((i) => i.code)).toEqual(["CODE_INVALID"]);
  });
  it("fixed code never exceeds the subtotal; expired/inactive/unknown codes are rejected", async () => {
    await mk(`insert into public.discount_codes (code, kind, value) values ('BIG','FIXED',500);
              insert into public.discount_codes (code, kind, value, ends_at, starts_at) values ('OLD','FIXED',5, now() - interval '1 day', now() - interval '2 day');
              insert into public.discount_codes (code, kind, value, is_active) values ('OFF','FIXED',5,false)`);
    const q = await quote([{ variant_id: f.variant, qty: 1 }], zone, "BIG");
    expect(q.discount).toBe(100);
    expect(q.total).toBe(30);                    // delivery is never discounted, total never negative
    for (const c of ["OLD", "OFF", "NOPE"]) expect((await quote([{ variant_id: f.variant, qty: 1 }], zone, c)).issues.map((i) => i.code), c).toEqual(["CODE_INVALID"]);
  });
  it("only staff with settings.manage can create codes; usage counter cannot be set by staff", async () => {
    await s.user(f.u.orders);
    await s.denied("insert into public.discount_codes (code, kind, value) values ('X1X','FIXED',5)");
    await s.user(f.u.admin);
    await s.q("insert into public.discount_codes (code, kind, value) values ('ADM','FIXED',5)");
    await s.denied("insert into public.discount_codes (code, kind, value, uses) values ('ADM2','FIXED',5, 99)");
    await s.denied("update public.discount_codes set uses = 0 where code = 'ADM'");
    await s.anon();
    await s.denied("select * from public.discount_codes");
  });
});

describe("placing orders", () => {
  it("COD is CONFIRMED immediately, stock is reserved, history and notification are recorded", async () => {
    await s.service();
    const r = await place();
    expect(r.status).toBe("CONFIRMED");
    expect(await stock()).toBe(8);
    const o = await orderOf(r.order_id);
    expect(o.payment_status).toBe("UNPAID");
    expect(o.source).toBe("WEBSITE");
    expect(String(o.order_number)).toMatch(/^MD-\d+$/);
    expect((await s.q("select 1 from public.order_items where order_id=$1 and quantity=2 and unit_price=100", [r.order_id])).rows.length).toBe(1);
    expect((await s.q("select 1 from public.inventory_movements where order_id=$1 and movement_type='SALE' and delta=-2", [r.order_id])).rows.length).toBe(1);
    expect((await s.q("select to_status from public.order_status_history where order_id=$1", [r.order_id])).rows).toEqual([{ to_status: "CONFIRMED" }]);
    const n = (await s.q<{ template_key: string; channel: string; status: string; locale: string }>("select template_key, channel, status, locale from public.notifications where order_id=$1", [r.order_id])).rows;
    expect(n).toEqual([{ template_key: "cod_confirmed", channel: "WHATSAPP", status: "PENDING", locale: "en" }]);
  });
  it("InstaPay starts AWAITING_PAYMENT (never paid, never confirmed)", async () => {
    await s.service();
    const r = await place({ payment_method: "INSTAPAY" });
    expect(r.status).toBe("AWAITING_PAYMENT");
    const o = await orderOf(r.order_id);
    expect(o.payment_status).toBe("UNPAID");
    expect((await s.q<{ template_key: string }>("select template_key from public.notifications where order_id=$1", [r.order_id])).rows[0].template_key).toBe("order_created");
  });
  it("rejects any other payment method", async () => {
    await s.service();
    for (const m of ["CARD", "", "cod", null]) expect(await s.denied("select public.place_order($1::jsonb)", [JSON.stringify(base({ payment_method: m }))])).toMatch(/INVALID_PAYMENT_METHOD/);
  });
  it("is atomic: insufficient stock creates nothing and leaves stock untouched", async () => {
    await s.service();
    const msg = await s.denied("select public.place_order($1::jsonb)", [JSON.stringify(base({ items: [{ variant_id: f.variant, qty: 50 }] }))]);
    expect(msg).toMatch(/ORDER_ISSUES/);
    expect(await stock()).toBe(10);
    expect((await s.q<{ n: number }>("select count(*)::int n from public.orders")).rows[0].n).toBe(0);
  });
  it("the last unit can be sold only once", async () => {
    await s.su();
    await s.q("update public.inventory set quantity = 1 where variant_id = $1", [f.variant]);
    await s.service();
    await place({ items: [{ variant_id: f.variant, qty: 1 }], phone: "+201000000011" });
    expect(await s.denied("select public.place_order($1::jsonb)", [JSON.stringify(base({ items: [{ variant_id: f.variant, qty: 1 }], phone: "+201000000012" }))])).toMatch(/ORDER_ISSUES/);
    expect(await stock()).toBe(0);
  });
  it("the same submission twice (idempotency key) creates ONE order and takes stock once", async () => {
    await s.service();
    const a = await place({ idempotency_key: "k-123456" });
    const b = await place({ idempotency_key: "k-123456" });
    expect(b.order_id).toBe(a.order_id);
    expect(b.replayed).toBe(true);
    expect(await stock()).toBe(8);
    expect((await s.q<{ n: number }>("select count(*)::int n from public.orders")).rows[0].n).toBe(1);
  });
  it("reuses the customer record for the same phone number", async () => {
    await s.service();
    await place({ phone: "+201009999999" });
    await place({ phone: "+201009999999", name: "Sara A." });
    expect((await s.q<{ n: number }>("select count(*)::int n from public.customers where phone='+201009999999'")).rows[0].n).toBe(1);
  });
  it("blocks more than 5 orders per phone per hour", async () => {
    await s.service();
    for (let i = 0; i < 5; i++) await place({ items: [{ variant_id: f.variant, qty: 1 }] });
    expect(await s.denied("select public.place_order($1::jsonb)", [JSON.stringify(base())])).toMatch(/RATE_LIMIT/);
  });
  it("validates customer details in the database too", async () => {
    await s.service();
    for (const bad of [{ name: "" }, { phone: "123" }, { address_line: "x" }, { notes: "n".repeat(501) }])
      expect(await s.denied("select public.place_order($1::jsonb)", [JSON.stringify(base(bad))])).toMatch(/INVALID_DETAILS/);
  });
  it("order totals and lines stay immutable after placement", async () => {
    await s.service();
    const r = await place();
    await s.service();
    await s.denied("update public.orders set total = 1, subtotal = 1 where id = $1", [r.order_id]);
    await s.denied("delete from public.order_items where order_id = $1", [r.order_id]);
  });
});

describe("InstaPay proof and verification", () => {
  const instapay = async () => { await s.service(); return (await place({ payment_method: "INSTAPAY" })).order_id as string; };
  const proof = async (id: string, sha = "a".repeat(64)) =>
    (await s.q<{ id: string }>("select public.record_payment_proof($1, 'WEBSITE', 'orders/x/1.png', 'image/png', 1000, $2, null) id", [id, sha])).rows[0].id;

  it("a proof moves the order to AWAITING_PAYMENT_VERIFICATION and nothing more", async () => {
    const id = await instapay();
    await s.service();
    await proof(id);
    const o = await orderOf(id);
    expect(o.status).toBe("AWAITING_PAYMENT_VERIFICATION");
    expect(o.payment_status).toBe("AWAITING_VERIFICATION");
    expect((await s.q<{ template_key: string }>("select template_key from public.notifications where order_id=$1 order by created_at", [id])).rows.map((r) => r.template_key)).toEqual(["order_created", "instapay_proof_received"]);
  });
  it("proofs are only accepted for InstaPay orders that are awaiting payment", async () => {
    await s.service();
    const cod = (await place()).order_id;
    expect(await s.denied("select public.record_payment_proof($1,'WEBSITE','p','image/png',1,'b','x')", [cod])).toMatch(/PROOF_NOT_ACCEPTED/);
    const id = await instapay();
    await s.service();
    await proof(id);
    expect(await s.denied("select public.record_payment_proof($1,'WEBSITE','p','image/png',1,'c',null)", [id])).toMatch(/PROOF_NOT_ACCEPTED/);   // already awaiting verification
  });
  it("the same screenshot file cannot be re-submitted for one order after it was rejected", async () => {
    const id = await instapay();
    await s.service();
    await proof(id, "d".repeat(64));
    await s.user(f.u.finance);
    await s.q("select public.verify_payment($1,'REJECTED','not a transfer')", [id]);
    await s.service();
    expect(await s.denied("select public.record_payment_proof($1,'WEBSITE','p2','image/png',5,$2,null)", [id, "d".repeat(64)])).toMatch(/duplicate|unique/i);
  });
  it("only a payment verifier can confirm; the service role and order managers cannot", async () => {
    const id = await instapay();
    await s.service();
    await proof(id);
    await s.service();
    expect(await s.denied("select public.verify_payment($1,'CONFIRMED',null)", [id])).toMatch(/authorized payment verifier/);
    await s.user(f.u.orders);
    expect(await s.denied("select public.verify_payment($1,'CONFIRMED',null)", [id])).toMatch(/authorized payment verifier/);
    await s.user(f.u.custA);
    await s.denied("select public.verify_payment($1,'CONFIRMED',null)", [id]);
    await s.anon();
    await s.denied("select public.verify_payment($1,'CONFIRMED',null)", [id]);
  });
  it("confirming: PAID + CONFIRMED + ledger + audit trail + customer notification", async () => {
    const id = await instapay();
    await s.service();
    const pid = await proof(id);
    await s.user(f.u.finance);
    await s.q("select public.verify_payment($1,'CONFIRMED','matches bank')", [id]);
    await s.su();
    const o = await orderOf(id);
    expect(o.status).toBe("CONFIRMED");
    expect(o.payment_status).toBe("PAID");
    expect((await s.q<{ status: string; reviewed_by: string }>("select status, reviewed_by from public.payment_proofs where id=$1", [pid])).rows[0]).toEqual({ status: "ACCEPTED", reviewed_by: f.u.finance });
    expect((await s.q("select 1 from public.payments where order_id=$1 and kind='PAYMENT_VERIFIED' and amount=230", [id])).rows.length).toBe(1);
    expect((await s.q("select 1 from public.payment_verification_logs where order_id=$1 and action='CONFIRMED' and performed_by=$2", [id, f.u.finance])).rows.length).toBe(1);
    expect((await s.q<{ template_key: string }>("select template_key from public.notifications where order_id=$1", [id])).rows.map((r) => r.template_key)).toContain("payment_verified");
  });
  it("rejecting needs a reason, keeps the order out of preparation, and lets the customer upload again", async () => {
    const id = await instapay();
    await s.service();
    await proof(id, "1".repeat(64));
    await s.user(f.u.finance);
    expect(await s.denied("select public.verify_payment($1,'REJECTED','  ')", [id])).toMatch(/REASON_REQUIRED/);
    await s.q("select public.verify_payment($1,'REJECTED','amount does not match')", [id]);
    await s.su();
    let o = await orderOf(id);
    expect(o.status).toBe("AWAITING_PAYMENT");
    expect(o.payment_status).toBe("REJECTED");
    expect((await s.q<{ rejection_reason: string }>("select rejection_reason from public.payment_proofs where order_id=$1", [id])).rows[0].rejection_reason).toBe("amount does not match");
    expect((await s.q<{ template_key: string }>("select template_key from public.notifications where order_id=$1", [id])).rows.map((r) => r.template_key)).toContain("proof_rejected");
    await s.service();
    await proof(id, "2".repeat(64));
    await s.su();
    o = await orderOf(id);
    expect(o.status).toBe("AWAITING_PAYMENT_VERIFICATION");
    expect(o.payment_status).toBe("AWAITING_VERIFICATION");
  });
  it("'request new screenshot' also returns the order to AWAITING_PAYMENT and logs both decisions", async () => {
    const id = await instapay();
    await s.service();
    await proof(id);
    await s.user(f.u.finance);
    await s.q("select public.verify_payment($1,'REQUESTED_NEW','screenshot is blurry')", [id]);
    await s.su();
    expect((await orderOf(id)).status).toBe("AWAITING_PAYMENT");
    expect((await s.q<{ action: string }>("select action from public.payment_verification_logs where order_id=$1 order by created_at, action", [id])).rows.map((r) => r.action).sort()).toEqual(["REJECTED", "REQUESTED_NEW"]);
  });
  it("cannot verify an order that is not awaiting verification", async () => {
    const id = await instapay();
    await s.user(f.u.finance);
    expect(await s.denied("select public.verify_payment($1,'CONFIRMED',null)", [id])).toMatch(/NOT_AWAITING_VERIFICATION/);
  });
  it("an InstaPay order cannot be moved to CONFIRMED by status update alone", async () => {
    const id = await instapay();
    await s.service();
    await proof(id);
    await s.user(f.u.orders);
    await s.denied("update public.orders set status='CONFIRMED' where id=$1", [id]);
    await s.user(f.u.finance);
    await s.denied("update public.orders set status='CONFIRMED', payment_status='PAID' where id=$1", [id]);
  });
});

describe("cancellation and stock", () => {
  it("cancelling before preparation restocks, records who/why, and keeps the order", async () => {
    await s.service();
    const id = (await place()).order_id as string;
    expect(await stock()).toBe(8);
    await s.user(f.u.orders);
    await s.q("update public.orders set status='CANCELLED', cancellation_reason_code='customer_request' where id=$1", [id]);
    await s.su();
    const o = await orderOf(id);
    expect(o.status).toBe("CANCELLED");
    expect(o.cancelled_by).toBe(f.u.orders);
    expect(await stock()).toBe(10);
    expect((await s.q("select 1 from public.inventory_movements where order_id=$1 and movement_type='CANCEL_RESTOCK' and delta=2", [id])).rows.length).toBe(1);
  });
  it("cancelling after preparation started does NOT restock automatically", async () => {
    await s.service();
    const id = (await place()).order_id as string;
    await s.user(f.u.orders);
    await s.q("update public.orders set status='PREPARING' where id=$1", [id]);
    await s.q("update public.orders set status='CANCELLED', cancellation_reason='customer unreachable' where id=$1", [id]);
    await s.su();
    expect(await stock()).toBe(8);
  });
  it("cancelling a paid InstaPay order forces refund review and still restocks", async () => {
    await s.service();
    const id = (await place({ payment_method: "INSTAPAY" })).order_id as string;
    await s.q("select public.record_payment_proof($1,'WEBSITE','p','image/png',1,$2,null)", [id, "9".repeat(64)]);
    await s.user(f.u.finance);
    await s.q("select public.verify_payment($1,'CONFIRMED',null)", [id]);
    await s.user(f.u.admin);
    await s.q("update public.orders set status='CANCELLED', cancellation_reason_code='out_of_stock' where id=$1", [id]);
    await s.su();
    expect((await orderOf(id)).payment_status).toBe("REFUND_REVIEW");
    expect(await stock()).toBe(10);
  });
  it("notification rows are never duplicated for the same event and never block the order", async () => {
    await s.service();
    const id = (await place({ idempotency_key: "k-abcdef" })).order_id as string;
    await place({ idempotency_key: "k-abcdef" });
    expect((await s.q<{ n: number }>("select count(*)::int n from public.notifications where order_id=$1", [id])).rows[0].n).toBe(1);
  });
});

describe("customers cannot read other people's orders or any payment data", () => {
  it("anon sees no orders, notifications or proofs", async () => {
    await s.service();
    await place();
    await s.anon();
    await s.denied("select * from public.orders");
    await s.denied("select * from public.notifications");
    await s.denied("select * from public.payment_proofs");
  });
});

describe("delivery priced by distance from the shop", () => {
  const cfg = async (over: Record<string, unknown> = {}) => {
    await s.su();
    await s.q("update public.business_settings set value = $1::jsonb where key = 'delivery_pricing'", [JSON.stringify({
      mode: "DISTANCE", shop_lat: 30.0444, shop_lng: 31.2357, base_fee: 20, per_km: 5, min_fee: 0, max_km: null, free_from: null, ...over,
    })]);
    await s.service();
  };
  const q = async (lat: number | null, lng: number | null) =>
    (await s.q<{ r: { issues: { code: string }[]; delivery_fee: number; total: number; zone: { distance_km: number } | null } }>(
      "select public.compute_quote($1::jsonb, null, null, $2, $3) r", [JSON.stringify([{ variant_id: f.variant, qty: 1 }]), lat, lng])).rows[0].r;

  it("charges base + per-km x distance (about 9.6 km east of the shop)", async () => {
    await cfg();
    const r = await q(30.0444, 31.3357);
    expect(r.issues).toEqual([]);
    expect(r.zone!.distance_km).toBeGreaterThan(9.4);
    expect(r.zone!.distance_km).toBeLessThan(9.8);
    expect(r.delivery_fee).toBe(Math.round(20 + 5 * r.zone!.distance_km));
    expect(r.total).toBe(100 + r.delivery_fee);
  });
  it("is free only when free_from is explicitly set and reached", async () => {
    await cfg();
    expect((await q(30.0444, 31.3357)).delivery_fee).toBeGreaterThan(0);          // off by default, even for big orders
    await cfg({ free_from: 100 });
    expect((await q(30.0444, 31.3357)).delivery_fee).toBe(0);
  });
  it("needs a location, rejects nonsense, and enforces the maximum distance", async () => {
    await cfg();
    expect((await q(null, null)).issues.map((i) => i.code)).toEqual(["LOCATION_REQUIRED"]);
    expect((await q(95, 31)).issues.map((i) => i.code)).toEqual(["LOCATION_INVALID"]);
    await cfg({ max_km: 5 });
    expect((await q(30.0444, 31.3357)).issues.map((i) => i.code)).toEqual(["OUT_OF_RANGE"]);
    await cfg({ shop_lat: null, shop_lng: null });
    expect((await q(30.0444, 31.3357)).issues.map((i) => i.code)).toEqual(["DELIVERY_NOT_CONFIGURED"]);
  });
  it("an order stores the pin and distance, with no zone, and the server price (not the client's)", async () => {
    await cfg();
    const r = await place({ zone_id: null, lat: 30.0444, lng: 31.3357, delivery_fee: 0 });
    const o = await orderOf(r.order_id);
    expect(o.delivery_zone_id).toBeNull();
    expect(Number(o.delivery_lat)).toBeCloseTo(30.0444, 4);
    expect(Number(o.delivery_distance_km)).toBeGreaterThan(9);
    expect(Number(o.delivery_fee)).toBeGreaterThan(60);
    expect(String(o.delivery_zone_name)).toContain("9.");
  });
  it("zone mode still works and ignores the pin for pricing", async () => {
    await s.su();
    await s.q("update public.business_settings set value = jsonb_set(value, '{mode}', '\"ZONE\"') where key = 'delivery_pricing'");
    await s.service();
    const r = await place({ lat: 30.1, lng: 31.4 });
    const o = await orderOf(r.order_id);
    expect(Number(o.delivery_fee)).toBe(30);
    expect(o.delivery_zone_id).toBe(zone);
  });
});
