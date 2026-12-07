import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "./harness";
import { fixtures, makeOrder, Session, submittedInstapay, type Fx } from "./helpers";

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

const object = async (bucket: string, path: string, ageDays = 0, size = 1000) => {
  await s.su();
  await s.q("insert into storage.objects (bucket_id, name, metadata, created_at) values ($1,$2,jsonb_build_object('size', $3::int, 'mimetype','image/jpeg'), now() - make_interval(days => $4))", [bucket, path, size, ageDays]);
};
const proof = async (order: string, path: string, status: string, ageDays = 200) => {
  await object("payment-proofs", path, ageDays);
  await s.q(`insert into public.payment_proofs (order_id, source, status, storage_path, reviewed_by, reviewed_at)
    values ($1,'WEBSITE',$2::public.proof_status,$3, case when $2::text = 'SUBMITTED' then null else $4::uuid end, case when $2::text = 'SUBMITTED' then null else now() - make_interval(days => $5) end)`, [order, status, path, f.u.admin, ageDays]);
};
/** Puts an order straight into a state (triggers off): the state machine itself is tested elsewhere. */
const force = async (order: string, status: string, pay: string) => {
  await s.su();
  await s.q("set local session_replication_role = replica");
  await s.q("update public.orders set status=$2::public.order_status, payment_status=$3::public.payment_status where id=$1", [order, status, pay]);
  await s.q("set local session_replication_role = origin");
};
const enableRules = async () => { await s.su(); await s.q("update public.storage_retention_rules set enabled = true"); };
const candidates = async () => {
  await s.service();
  return (await s.q<{ r: { path: string }[] }>("select public.retention_candidates(false) r")).rows[0].r.map((x) => x.path).sort();
};

describe("retention", () => {
  it("never selects payment evidence that is still open, even when very old", async () => {
    const underReview = await submittedInstapay(s, f);
    await proof(underReview, "a/review.jpg", "SUBMITTED");
    const rejected = await submittedInstapay(s, f);
    await force(rejected, "AWAITING_PAYMENT", "REJECTED");
    await proof(rejected, "b/rejected.jpg", "REJECTED");
    const disputed = await makeOrder(s, f, { method: "INSTAPAY" });
    await force(disputed, "CONFIRMED", "REFUND_REVIEW");
    await proof(disputed, "c/refund.jpg", "ACCEPTED");
    await enableRules();
    expect(await candidates()).toEqual([]);
  });
  it("selects verified evidence only after the period, counted from verification", async () => {
    const order = await makeOrder(s, f, { method: "INSTAPAY" });
    await force(order, "CONFIRMED", "PAID");
    await proof(order, "d/old.jpg", "ACCEPTED", 91);
    const other = await makeOrder(s, f);
    await proof(other, "e/recent.jpg", "ACCEPTED", 30);
    expect(await candidates()).toEqual([]);                    // rules are off by default
    await enableRules();
    expect(await candidates()).toEqual(["d/old.jpg"]);
  });
  it("respects exclusions and never touches product photos", async () => {
    await object("customer-uploads", "x/keep.jpg", 400);
    await object("customer-uploads", "x/go.jpg", 400);
    await object("product-images", "p/photo.jpg", 900);
    await s.user(f.u.admin);
    await s.q("select public.set_file_exclusion('customer-uploads','x/keep.jpg', true)");
    await enableRules();
    expect(await candidates()).toEqual(["x/go.jpg"]);
  });
});

describe("recording a deletion", () => {
  it("keeps the order and proof records and writes an immutable log", async () => {
    const order = await makeOrder(s, f);
    await proof(order, "g/p.jpg", "ACCEPTED");
    await s.service();
    await s.q("select public.record_file_deletions($1::jsonb, 'MANUAL', 'test', null, $2)", [JSON.stringify([{ bucket: "payment-proofs", path: "g/p.jpg", category: "payment_proof", size_bytes: 1000 }]), f.u.admin]);
    await s.su();
    const p = (await s.q<{ storage_path: string | null; file_deleted_at: string | null; status: string }>("select * from public.payment_proofs where order_id=$1", [order])).rows[0];
    expect([p.storage_path, p.status]).toEqual([null, "ACCEPTED"]);
    expect(p.file_deleted_at).not.toBeNull();
    expect((await s.q("select 1 from public.orders where id=$1", [order])).rows).toHaveLength(1);
    expect((await s.q<{ order_id: string }>("select * from public.storage_deletion_logs")).rows[0].order_id).toBe(order);
    await s.denied("delete from public.storage_deletion_logs");
  });
  it("removes the catalogue reference for a product photo", async () => {
    await object("product-images", "p/1.jpg");
    await s.q("insert into public.product_images (product_id, storage_path) values ($1,'p/1.jpg')", [f.product]);
    await s.service();
    await s.q("select public.record_file_deletions($1::jsonb, 'MANUAL', null, null, null)", [JSON.stringify([{ bucket: "product-images", path: "p/1.jpg" }])]);
    await s.su();
    expect((await s.q("select 1 from public.product_images")).rows).toHaveLength(0);
  });
  it("gives the product another main photo when the main one is deleted", async () => {
    await object("product-images", "p/1.jpg");
    await s.q("insert into public.product_images (product_id, storage_path, is_primary, display_order) values ($1,'p/1.jpg',true,0), ($1,'p/2.jpg',false,1)", [f.product]);
    await s.service();
    await s.q("select public.record_file_deletions($1::jsonb, 'MANUAL', null, null, null)", [JSON.stringify([{ bucket: "product-images", path: "p/1.jpg" }])]);
    await s.su();
    expect((await s.q("select storage_path, is_primary from public.product_images")).rows).toEqual([{ storage_path: "p/2.jpg", is_primary: true }]);
  });
});

describe("access", () => {
  it("only storage staff can list files; nobody but the server can record deletions", async () => {
    await object("customer-uploads", "x/1.jpg");
    for (const who of [f.u.custA, f.u.orders, f.u.support, f.u.finance]) {
      await s.user(who);
      await s.denied("select public.storage_browse('', '', null, null, 'new', 0, 10)");
      await s.denied("select public.storage_usage()");
      await s.denied("select public.retention_candidates(true)");
      await s.denied("select public.set_file_exclusion('customer-uploads','x/1.jpg', true)");
    }
    await s.user(f.u.admin);
    const r = (await s.q<{ r: { total: number } }>("select public.storage_browse('customer_upload', '', null, null, 'size', 0, 10) r")).rows[0].r;
    expect(r.total).toBe(1);
    await s.denied("select public.record_file_deletions('[]'::jsonb, 'MANUAL', null, null, null)");
    await s.denied("select * from public.storage_files_all()");
    await s.anon();
    await s.denied("select public.storage_usage()");
  });
  it("database cleanup is super admin only and leaves business records", async () => {
    const order = await makeOrder(s, f);
    await s.su();
    await s.q("insert into public.whatsapp_webhook_events (event_key, payload, received_at, processed_at) values ('old','{}', now() - interval '40 days', now())");
    await s.q("insert into public.whatsapp_webhook_events (event_key, payload, received_at) values ('unprocessed','{}', now() - interval '40 days')");
    await s.q("insert into public.notifications (order_id, channel, template_key, status, created_at) values ($1,'WHATSAPP','x','SENT', now() - interval '100 days')", [order]);
    await s.user(f.u.admin);
    await s.denied("select public.database_cleanup(false)");
    await s.user(f.u.superAdmin);
    const preview = (await s.q<{ r: Record<string, number> }>("select public.database_cleanup(false) r")).rows[0].r;
    expect(preview).toMatchObject({ webhook_events: 1, notifications: 0 });     // the order is still open
    await s.q("select public.database_cleanup(true)");
    await s.su();
    expect((await s.q("select 1 from public.whatsapp_webhook_events")).rows).toHaveLength(1);
    expect((await s.q("select 1 from public.notifications where template_key='x'")).rows).toHaveLength(1);
    expect((await s.q("select 1 from public.orders where id=$1", [order])).rows).toHaveLength(1);
    expect((await s.q("select 1 from public.cleanup_runs where kind='DATABASE'")).rows).toHaveLength(1);
  });
});

describe("customer analytics", () => {
  it("counts real sales only and is closed to staff without analytics", async () => {
    await makeOrder(s, f);
    await makeOrder(s, f);
    const cancelled = await makeOrder(s, f);
    await s.service();
    await s.q("update public.orders set status='CANCELLED', cancellation_reason='x' where id=$1", [cancelled]);
    await s.user(f.u.finance);
    const rows = (await s.q<{ r: { name: string; orders: number; spent: number; lifetime_value: number }[] }>("select public.customer_stats() r")).rows[0].r;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: "Alice", orders: 2, spent: 260, lifetime_value: 200 });
    const t = (await s.q<{ r: { orders: number } }>("select public.purchase_timing(current_date - 30, current_date + 1) r")).rows[0].r;
    expect(t.orders).toBe(2);
    for (const who of [f.u.support, f.u.orders, f.u.custA]) { await s.user(who); await s.denied("select public.customer_stats()"); }
    await s.anon();
    await s.denied("select public.customer_stats()");
  });
});
