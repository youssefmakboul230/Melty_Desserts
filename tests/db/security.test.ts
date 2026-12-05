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

// Role ids are resolved up-front: a non-staff caller cannot SELECT from roles, which would turn the insert into a silent no-op.
const GRANT = (role: string, user: string) => `insert into public.user_roles (user_id, role_id) values ('${user}', ${f.roles[role]})`;

describe("RBAC and privilege escalation", () => {
  it("a new signup gets a profile and NO roles/permissions", async () => {
    await s.user(f.u.nobody);
    expect((await s.q("select my_permissions() p")).rows[0]).toEqual({ p: [] });
    expect((await s.q("select is_staff() v")).rows[0]).toEqual({ v: false });
  });
  it("a normal user cannot grant themselves any role", async () => {
    await s.user(f.u.nobody);
    await s.denied(GRANT("super_admin", f.u.nobody));
    await s.denied(GRANT("admin", f.u.nobody));
  });
  it("order manager / admin cannot grant roles; only staff.manage (super admin) can", async () => {
    await s.user(f.u.orders);
    await s.denied(GRANT("admin", f.u.nobody));
    await s.user(f.u.admin);
    await s.denied(GRANT("order_manager", f.u.nobody));
    await s.user(f.u.superAdmin);
    await s.q(GRANT("order_manager", f.u.nobody));
    await s.user(f.u.nobody);
    expect((await s.q<{ p: string[] }>("select my_permissions() p")).rows[0].p).toContain("orders.view");
  });
  it("last super admin cannot be removed", async () => {
    await s.user(f.u.superAdmin);
    await s.denied("delete from public.user_roles where user_id=$1", [f.u.superAdmin]);
  });
  it("a user cannot change their own is_active; can edit their own name; cannot edit others", async () => {
    await s.user(f.u.nobody);
    await s.denied("update public.profiles set is_active=false where id=$1", [f.u.nobody]);
    await s.q("update public.profiles set full_name='Me' where id=$1", [f.u.nobody]);
    await s.noRows("update public.profiles set full_name='Hacked' where id=$1", [f.u.custA]);
    await s.denied("update public.profiles set id=$2 where id=$1", [f.u.nobody, "00000000-0000-4000-8000-0000000fffff"]);
  });
  it("deactivated staff lose all permissions immediately", async () => {
    await makeOrder(s, f);
    await s.su();
    await s.q("update public.profiles set is_active=false where id=$1", [f.u.finance]);
    await s.user(f.u.finance);
    expect((await s.q("select has_permission('payments.verify') v")).rows[0]).toEqual({ v: false });
    expect((await s.q("select count(*)::int n from public.orders")).rows[0]).toEqual({ n: 0 });
  });
  it("role_permissions can only be changed by a super admin", async () => {
    const sql = "insert into public.role_permissions (role_id, permission_key) select id,'payments.verify' from public.roles where key='order_manager'";
    await s.user(f.u.admin);
    await s.denied(sql);
    await s.user(f.u.superAdmin);
    await s.q(sql);
  });
});

describe("RLS: data exposure", () => {
  it("anon sees only ACTIVE catalog, never inactive products", async () => {
    await s.anon();
    expect((await s.q("select slug from public.products")).rows).toEqual([{ slug: "dark-box" }]);
    expect((await s.q("select count(*)::int n from public.product_variants")).rows[0]).toEqual({ n: 1 });
    expect((await s.q("select count(*)::int n from public.product_translations")).rows[0]).toEqual({ n: 1 });
  });
  it("anon cannot read or write any private table", async () => {
    await makeOrder(s, f);
    await s.anon();
    for (const t of [
      "orders", "order_items", "customers", "customer_addresses", "profiles", "user_roles", "audit_logs", "payment_proofs",
      "inventory", "inventory_movements", "loyalty_accounts", "whatsapp_messages", "notifications", "storage_file_records",
      "order_access_tokens", "whatsapp_webhook_events",
    ]) {
      await s.denied(`select * from public.${t} limit 1`);
    }
    await s.denied("insert into public.customers (full_name, phone) values ('x','0123456')");
    await s.denied("update public.products set status='INACTIVE'");
    await s.denied("delete from public.products");
  });
  it("anon reads public settings but never sensitive ones (InstaPay details) or internal ones", async () => {
    await s.anon();
    const keys = (await s.q<{ key: string }>("select key from public.business_settings")).rows.map((r) => r.key);
    expect(keys).toContain("contact");
    expect(keys).not.toContain("instapay");
    expect(keys).not.toContain("loyalty");
  });
  it("customer A sees only own orders; B's data is invisible (IDOR)", async () => {
    const a = await makeOrder(s, f, { customer: f.customerA });
    const b = await makeOrder(s, f, { customer: f.customerB });
    await s.user(f.u.custA);
    expect((await s.q<{ id: string }>("select id from public.orders")).rows.map((r) => r.id)).toEqual([a]);
    expect((await s.q("select count(*)::int n from public.orders where id=$1", [b])).rows[0]).toEqual({ n: 0 });
    expect((await s.q("select count(*)::int n from public.order_items where order_id=$1", [b])).rows[0]).toEqual({ n: 0 });
    expect((await s.q("select count(*)::int n from public.customers where id=$1", [f.customerB])).rows[0]).toEqual({ n: 0 });
  });
  it("customers cannot read internal notes, history, payments or other customers", async () => {
    const a = await makeOrder(s, f, { customer: f.customerA });
    await s.su();
    await s.q("insert into public.order_notes (order_id, note) values ($1,'internal')", [a]);
    await s.user(f.u.custA);
    for (const t of ["order_notes", "order_status_history", "payments", "payment_verification_logs", "customer_notes"]) {
      expect((await s.q(`select count(*)::int n from public.${t}`)).rows[0], t).toEqual({ n: 0 });
    }
    expect((await s.q("select count(*)::int n from public.customers")).rows[0]).toEqual({ n: 1 });
  });
  it("customers cannot create or modify orders directly", async () => {
    const a = await makeOrder(s, f);
    await s.user(f.u.custA);
    await s.denied(`insert into public.orders (customer_id,status,payment_method,customer_name,phone,delivery_zone_name,address_line,subtotal,delivery_fee,total)
      values ('${f.customerA}','CONFIRMED','COD','A','0100000','Cairo','x',1,0,1)`);
    await s.noRows("update public.orders set status='DELIVERED' where id=$1", [a]);
    await s.denied("update public.orders set total=1, subtotal=1 where id=$1", [a]);
    expect((await s.q("select status from public.orders where id=$1", [a])).rows[0]).toEqual({ status: "CONFIRMED" });
  });
  it("staff without the permission see nothing (support cannot see payments/proofs/audit)", async () => {
    await makeOrder(s, f, { method: "INSTAPAY" });
    await s.user(f.u.support);
    expect((await s.q("select count(*)::int n from public.payment_proofs")).rows[0]).toEqual({ n: 0 });
    expect((await s.q("select count(*)::int n from public.payments")).rows[0]).toEqual({ n: 0 });
    expect((await s.q("select count(*)::int n from public.audit_logs")).rows[0]).toEqual({ n: 0 });
    expect((await s.q("select count(*)::int n from public.orders")).rows[0]).toEqual({ n: 1 }); // has orders.view
  });
  it("sensitive settings need settings.manage_sensitive", async () => {
    await s.user(f.u.admin);
    expect((await s.q("select count(*)::int n from public.business_settings where key='instapay'")).rows[0]).toEqual({ n: 0 });
    await s.noRows(`update public.business_settings set value='{"link":"evil"}' where key='instapay'`);
    await s.denied(`update public.business_settings set is_sensitive=false, is_public=true where key='instapay'`).catch(() => undefined);
    await s.q(`update public.business_settings set value='{"whatsapp_number":"0100"}' where key='contact'`);
    await s.user(f.u.superAdmin);
    await s.q(`update public.business_settings set value='{"link":"ok"}' where key='instapay'`);
    await s.user(f.u.admin);
    expect((await s.q("select count(*)::int n from public.business_settings where key='instapay'")).rows[0]).toEqual({ n: 0 });
  });
});

describe("audit log integrity", () => {
  it("changes are recorded with the acting user", async () => {
    await s.user(f.u.superAdmin);
    await s.q("update public.products set is_featured=true where slug='dark-box'");
    const r = await s.q("select actor_id, action from public.audit_logs where entity_type='products' and action='UPDATE'");
    expect(r.rows[0]).toEqual({ actor_id: f.u.superAdmin, action: "UPDATE" });
  });
  it("audit rows cannot be updated, deleted or truncated by anyone, even service role or superuser", async () => {
    await s.service();
    await s.q("update public.products set is_featured=true where slug='dark-box'");
    for (const actor of [() => s.service(), () => s.su(), () => s.user(f.u.superAdmin)]) {
      await actor();
      await s.denied("update public.audit_logs set action='X'");
      await s.denied("delete from public.audit_logs");
    }
    await s.su();
    await s.denied("truncate public.audit_logs");
  });
  it("price change is audited with old and new values", async () => {
    await s.user(f.u.admin);
    await s.q("update public.product_variants set price=120 where sku='SKU-1'");
    const r = await s.q("select old_data->>'price' o, new_data->>'price' n from public.audit_logs where entity_type='product_variants' and action='UPDATE'");
    expect(r.rows[0]).toEqual({ o: "100.00", n: "120.00" });
  });
  it("role grants and setting changes are audited", async () => {
    await s.user(f.u.superAdmin);
    await s.q(GRANT("order_manager", f.u.nobody));
    await s.q(`update public.business_settings set value='{"link":"x"}' where key='instapay'`);
    const r = await s.q<{ entity_type: string }>("select distinct entity_type from public.audit_logs where actor_id=$1", [f.u.superAdmin]);
    expect(r.rows.map((x) => x.entity_type).sort()).toEqual(["business_settings", "user_roles"]);
  });
});

describe("order & payment business rules", () => {
  it("COD orders are CONFIRMED on insert; any other start state is rejected", async () => {
    const id = await makeOrder(s, f, { method: "COD" });
    expect((await s.q("select status, payment_status from public.orders where id=$1", [id])).rows[0]).toEqual({ status: "CONFIRMED", payment_status: "UNPAID" });
    await s.service();
    await s.denied(`insert into public.orders (customer_id,status,payment_method,customer_name,phone,delivery_zone_name,address_line,subtotal,delivery_fee,total)
      values ('${f.customerA}','AWAITING_PAYMENT','COD','A','0100000','Cairo','x',1,0,1)`);
  });
  it("InstaPay orders must start AWAITING_PAYMENT/UNPAID, never confirmed or paid", async () => {
    await s.service();
    await s.denied(`insert into public.orders (customer_id,status,payment_method,customer_name,phone,delivery_zone_name,address_line,subtotal,delivery_fee,total)
      values ('${f.customerA}','CONFIRMED','INSTAPAY','A','0100000','Cairo','x',1,0,1)`);
    await s.denied(`insert into public.orders (customer_id,status,payment_status,payment_method,customer_name,phone,delivery_zone_name,address_line,subtotal,delivery_fee,total)
      values ('${f.customerA}','AWAITING_PAYMENT','PAID','INSTAPAY','A','0100000','Cairo','x',1,0,1)`);
  });
  it("totals must be arithmetically consistent and lines must equal price x quantity", async () => {
    await s.service();
    await s.denied(`insert into public.orders (customer_id,status,payment_method,customer_name,phone,delivery_zone_name,address_line,subtotal,delivery_fee,total)
      values ('${f.customerA}','CONFIRMED','COD','A','0100000','Cairo','x',100,30,1)`);
    const id = await makeOrder(s, f);
    await s.denied("insert into public.order_items (order_id, variant_id, product_id, product_name_en, sku, unit_price, quantity, line_total) values ($1,$2,$3,'x','s',10,2,5)", [id, f.variant, f.product]);
  });
  it("financial fields, snapshots and order lines are immutable (even for service role / superuser)", async () => {
    const id = await makeOrder(s, f);
    for (const actor of [() => s.service(), () => s.su()]) {
      await actor();
      await s.denied("update public.orders set total=1, subtotal=1, delivery_fee=0 where id=$1", [id]);
      await s.denied("update public.orders set payment_method='INSTAPAY' where id=$1", [id]);
      await s.denied("update public.order_items set unit_price=1, line_total=1 where order_id=$1", [id]);
      await s.denied("delete from public.order_items where order_id=$1", [id]);
      await s.denied("delete from public.orders where id=$1", [id]);
    }
  });
  it("price changes never alter existing order lines", async () => {
    const id = await makeOrder(s, f);
    await s.user(f.u.admin);
    await s.q("update public.product_variants set price=999 where id=$1", [f.variant]);
    await s.su();
    expect((await s.q("select unit_price::text p from public.order_items where order_id=$1", [id])).rows[0]).toEqual({ p: "100.00" });
  });

  it("InstaPay cannot be accepted without verification, whoever tries (order manager, admin, service role, superuser)", async () => {
    const id = await makeOrder(s, f, { method: "INSTAPAY" });
    for (const actor of [() => s.user(f.u.orders), () => s.service(), () => s.user(f.u.admin), () => s.su()]) {
      await actor();
      await s.denied("update public.orders set status='CONFIRMED' where id=$1", [id]);
      await s.denied("update public.orders set status='PREPARING' where id=$1", [id]);
      await s.denied("update public.orders set payment_status='PAID' where id=$1", [id]);
      await s.denied("update public.orders set status='CONFIRMED', payment_status='PAID' where id=$1", [id]);
    }
  });
  it("a proof submission only moves the order to AWAITING_PAYMENT_VERIFICATION; it never confirms", async () => {
    const id = await submittedInstapay(s, f);
    await s.service();
    await s.denied("update public.orders set status='CONFIRMED' where id=$1", [id]);
    await s.denied("update public.orders set payment_status='PAID' where id=$1", [id]);
    expect((await s.q("select status, payment_status from public.orders where id=$1", [id])).rows[0]).toEqual({ status: "AWAITING_PAYMENT_VERIFICATION", payment_status: "AWAITING_VERIFICATION" });
  });
  it("only a payments.verify user can record a decision; service role/webhooks/order managers/others cannot", async () => {
    const id = await makeOrder(s, f, { method: "INSTAPAY" });
    const log = (by: string) => ["insert into public.payment_verification_logs (order_id, action, performed_by) values ($1,'CONFIRMED',$2)", [id, by]] as [string, string[]];
    for (const actor of [() => s.service(), () => s.su(), () => s.user(f.u.orders), () => s.user(f.u.admin), () => s.user(f.u.custA), () => s.anon()]) {
      await actor();
      await s.denied(...log(f.u.finance));
    }
    await s.user(f.u.orders);
    await s.denied(...log(f.u.orders));
    await s.user(f.u.finance); // cannot impersonate another verifier
    await s.denied(...log(f.u.superAdmin));
  });
  it("full InstaPay path: proof -> finance confirms -> CONFIRMED+PAID -> preparation, with history and audit", async () => {
    const id = await submittedInstapay(s, f);
    await s.user(f.u.finance);
    await s.q("insert into public.payment_verification_logs (order_id, action, performed_by, notes) values ($1,'CONFIRMED',$2,'funds received')", [id, f.u.finance]);
    await s.q("update public.orders set payment_status='PAID', status='CONFIRMED' where id=$1", [id]);
    expect((await s.q("select status, payment_status from public.orders where id=$1", [id])).rows[0]).toEqual({ status: "CONFIRMED", payment_status: "PAID" });
    await s.user(f.u.orders);
    await s.q("update public.orders set status='PREPARING' where id=$1", [id]);
    await s.su();
    const h = (await s.q<{ to_status: string }>("select to_status from public.order_status_history where order_id=$1", [id])).rows.map((r) => r.to_status);
    expect(h).toEqual(expect.arrayContaining(["AWAITING_PAYMENT", "AWAITING_PAYMENT_VERIFICATION", "CONFIRMED", "PREPARING"]));
    expect((await s.q("select count(*)::int n from public.audit_logs where entity_type='payment_verification_logs'")).rows[0]).toEqual({ n: 1 });
  });
  it("one confirmation cannot be reused for a different order", async () => {
    const o1 = await submittedInstapay(s, f);
    const o2 = await submittedInstapay(s, f);
    await s.user(f.u.finance);
    await s.q("insert into public.payment_verification_logs (order_id, action, performed_by) values ($1,'CONFIRMED',$2)", [o1, f.u.finance]);
    await s.denied("update public.orders set payment_status='PAID', status='CONFIRMED' where id=$1", [o2]);
  });
  it("a confirmation from an earlier transaction cannot be replayed later", async () => {
    const id = await submittedInstapay(s, f);
    await s.user(f.u.finance);
    // Simulate a log row created in an older transaction.
    await s.q("insert into public.payment_verification_logs (order_id, action, performed_by) values ($1,'CONFIRMED',$2)", [id, f.u.finance]);
    await s.su();
    await s.db.exec(`alter table public.payment_verification_logs disable trigger pvl_immutable`);
    await s.q("update public.payment_verification_logs set created_txid = created_txid - 1 where order_id=$1", [id]);
    await s.db.exec(`alter table public.payment_verification_logs enable trigger pvl_immutable`);
    await s.user(f.u.finance);
    await s.denied("update public.orders set payment_status='PAID', status='CONFIRMED' where id=$1", [id]);
  });
  it("rejection keeps the order out of preparation and lets the customer resubmit", async () => {
    const id = await submittedInstapay(s, f);
    await s.user(f.u.finance);
    await s.denied("update public.orders set payment_status='REJECTED', status='AWAITING_PAYMENT' where id=$1", [id]); // needs a decision
    await s.q("insert into public.payment_verification_logs (order_id, action, performed_by, notes) values ($1,'REJECTED',$2,'blurry')", [id, f.u.finance]);
    await s.q("update public.orders set payment_status='REJECTED', status='AWAITING_PAYMENT' where id=$1", [id]);
    await s.denied("update public.orders set status='CONFIRMED' where id=$1", [id]);
    await s.service();
    await s.q("update public.orders set payment_status='AWAITING_VERIFICATION', status='AWAITING_PAYMENT_VERIFICATION' where id=$1", [id]);
  });
  it("status machine rejects skipping steps and leaving terminal states", async () => {
    const id = await makeOrder(s, f);
    await s.user(f.u.orders);
    await s.denied("update public.orders set status='DELIVERED' where id=$1", [id]);
    await s.denied("update public.orders set status='OUT_FOR_DELIVERY' where id=$1", [id]);
    for (const st of ["PREPARING", "READY_FOR_DELIVERY", "OUT_FOR_DELIVERY", "DELIVERED"]) await s.q("update public.orders set status=$2 where id=$1", [id, st]);
    await s.denied("update public.orders set status='PREPARING' where id=$1", [id]);
    await s.denied("update public.orders set status='CANCELLED', cancellation_reason='x' where id=$1", [id]);
  });
  it("customer support and inventory staff cannot change order status", async () => {
    const id = await makeOrder(s, f);
    for (const u of [f.u.support, f.u.inventory]) {
      await s.user(u);
      await s.noRows("update public.orders set status='PREPARING' where id=$1", [id]);
    }
  });
  it("COD payment is only recorded as PAID on delivery", async () => {
    const id = await makeOrder(s, f);
    await s.user(f.u.orders);
    await s.denied("update public.orders set payment_status='PAID' where id=$1", [id]);
    for (const st of ["PREPARING", "READY_FOR_DELIVERY", "OUT_FOR_DELIVERY"]) await s.q("update public.orders set status=$2 where id=$1", [id, st]);
    await s.q("update public.orders set status='DELIVERED', payment_status='PAID' where id=$1", [id]);
  });
});

describe("cancellation", () => {
  it("requires permission and a reason; keeps the record, history and audit trail", async () => {
    const id = await makeOrder(s, f);
    await s.user(f.u.support);
    await s.noRows("update public.orders set status='CANCELLED', cancellation_reason='x' where id=$1", [id]);
    await s.user(f.u.orders);
    await s.denied("update public.orders set status='CANCELLED' where id=$1", [id]);
    await s.q("update public.orders set status='CANCELLED', cancellation_reason_code='out_of_stock', cancellation_reason='Sold out' where id=$1", [id]);
    const o = (await s.q<{ status: string; cancelled_by: string; cancelled_at: string }>("select status, cancelled_by, cancelled_at from public.orders where id=$1", [id])).rows[0];
    expect(o.status).toBe("CANCELLED");
    expect(o.cancelled_by).toBe(f.u.orders);
    expect(o.cancelled_at).toBeTruthy();
    await s.su();
    const h = (await s.q("select from_status, to_status from public.order_status_history where order_id=$1 and to_status='CANCELLED'", [id])).rows;
    expect(h).toEqual([{ from_status: "CONFIRMED", to_status: "CANCELLED" }]);
    expect((await s.q("select count(*)::int n from public.audit_logs where entity_type='orders' and entity_id=$1 and action='UPDATE'", [id])).rows[0]).toEqual({ n: 1 });
    await s.denied("update public.orders set cancellation_reason='edited' where id=$1", [id]);
    await s.denied("update public.orders set status='CONFIRMED' where id=$1", [id]);
  });
  it("cancelling a PAID InstaPay order forces refund review; only finance can record the refund", async () => {
    const id = await submittedInstapay(s, f);
    await s.user(f.u.finance);
    await s.q("insert into public.payment_verification_logs (order_id, action, performed_by) values ($1,'CONFIRMED',$2)", [id, f.u.finance]);
    await s.q("update public.orders set payment_status='PAID', status='CONFIRMED' where id=$1", [id]);
    await s.user(f.u.orders);
    await s.q("update public.orders set status='CANCELLED', cancellation_reason='customer request' where id=$1", [id]);
    expect((await s.q("select payment_status from public.orders where id=$1", [id])).rows[0]).toEqual({ payment_status: "REFUND_REVIEW" });
    await s.denied("update public.orders set payment_status='REFUNDED' where id=$1", [id]);
    await s.user(f.u.finance);
    await s.q("update public.orders set payment_status='REFUNDED' where id=$1", [id]);
  });
});

describe("inventory", () => {
  it("every variant has inventory; stock changes only via adjust_stock and each change is logged", async () => {
    await s.user(f.u.inventory);
    expect((await s.q("select quantity from public.inventory where variant_id=$1", [f.variant])).rows[0]).toEqual({ quantity: 0 });
    await s.denied("update public.inventory set quantity=999 where variant_id=$1", [f.variant]);
    await s.q("select adjust_stock($1, 20, 'RECEIVE', 'delivery')", [f.variant]);
    await s.q("select adjust_stock($1, -5, 'DAMAGE', 'melted')", [f.variant]);
    const m = (await s.q("select previous_quantity, new_quantity, delta, created_by, reason from public.inventory_movements order by new_quantity desc")).rows;
    expect(m).toEqual([
      { previous_quantity: 0, new_quantity: 20, delta: 20, created_by: f.u.inventory, reason: "delivery" },
      { previous_quantity: 20, new_quantity: 15, delta: -5, created_by: f.u.inventory, reason: "melted" },
    ]);
  });
  it("cannot oversell or go negative; reason required; movements immutable", async () => {
    await s.user(f.u.inventory);
    await s.q("select adjust_stock($1, 3, 'RECEIVE')", [f.variant]);
    await s.denied("select adjust_stock($1, -4, 'SALE')", [f.variant]);
    await s.denied("select adjust_stock($1, -1, 'MANUAL_CORRECTION')", [f.variant]);
    await s.denied("select adjust_stock($1, 0, 'RECEIVE')", [f.variant]);
    await s.denied("update public.inventory_movements set delta=100");
    await s.denied("delete from public.inventory_movements");
    expect((await s.q("select quantity from public.inventory where variant_id=$1", [f.variant])).rows[0]).toEqual({ quantity: 3 });
  });
  it("users without inventory.manage cannot adjust stock; trusted server can", async () => {
    for (const a of [() => s.anon(), () => s.user(f.u.custA), () => s.user(f.u.support), () => s.user(f.u.orders)]) {
      await a();
      await s.denied("select adjust_stock($1, 5, 'RECEIVE')", [f.variant]);
    }
    await s.service();
    await s.q("select adjust_stock($1, 5, 'RECEIVE')", [f.variant]);
  });
  it("products and variants with order history cannot be deleted", async () => {
    await makeOrder(s, f);
    await s.user(f.u.superAdmin);
    await s.denied("delete from public.product_variants where id=$1", [f.variant]);
    await s.denied("delete from public.products where id=$1", [f.product]);
  });
});

describe("integrity constraints", () => {
  it("loyalty points are issued once per order+type; ledger and balances are not user-writable", async () => {
    const id = await makeOrder(s, f);
    await s.service();
    await s.q("insert into public.loyalty_transactions (customer_id, order_id, type, points, balance_after) values ($1,$2,'EARN',130,130)", [f.customerA, id]);
    await s.denied("insert into public.loyalty_transactions (customer_id, order_id, type, points, balance_after) values ($1,$2,'EARN',130,260)", [f.customerA, id]);
    await s.denied("update public.loyalty_transactions set points=9999");
    await s.denied("delete from public.loyalty_transactions");
    await s.user(f.u.custA);
    await s.denied("insert into public.loyalty_transactions (customer_id, type, points, balance_after) values ($1,'ADJUST',500,500)", [f.customerA]);
    await s.denied("update public.loyalty_accounts set balance=100000");
  });
  it("duplicate WhatsApp webhook events are rejected; the table is service-role only", async () => {
    await s.service();
    await s.q("insert into public.whatsapp_webhook_events (event_key, payload) values ('wamid.1','{}')");
    await s.denied("insert into public.whatsapp_webhook_events (event_key, payload) values ('wamid.1','{}')");
    await s.user(f.u.superAdmin);
    await s.denied("select * from public.whatsapp_webhook_events");
  });
  it("duplicate checkout submissions are blocked by the idempotency key", async () => {
    await s.service();
    const sql = `insert into public.orders (customer_id,status,payment_method,customer_name,phone,delivery_zone_name,address_line,subtotal,delivery_fee,total,idempotency_key)
      values ('${f.customerA}','CONFIRMED','COD','A','0100000','Cairo','x',1,0,1,'key-1')`;
    await s.q(sql);
    await s.denied(sql);
  });
  it("the same proof image is not stored twice for one order", async () => {
    const id = await makeOrder(s, f, { method: "INSTAPAY" });
    await s.service();
    const sql = "insert into public.payment_proofs (order_id, source, storage_path, sha256) values ($1,'WEBSITE','p/1.jpg','abc')";
    await s.q(sql, [id]);
    await s.denied(sql, [id]);
  });
  it("accepted/rejected proofs must carry a reviewer", async () => {
    const id = await makeOrder(s, f, { method: "INSTAPAY" });
    await s.service();
    await s.denied("insert into public.payment_proofs (order_id, source, status) values ($1,'WEBSITE','ACCEPTED')", [id]);
  });
});

describe("Storage policies", () => {
  beforeEach(async () => {
    await s.su();
    await s.q("insert into storage.objects (bucket_id, name) values ('payment-proofs','o/1.jpg'),('product-images','p/1.jpg'),('customer-uploads','c/1.jpg')");
  });
  it("buckets have the agreed limits and privacy", async () => {
    await s.su();
    const r = (await s.q("select id, public, file_size_limit::text from storage.buckets order by id")).rows;
    expect(r).toEqual([
      { id: "brand-assets", public: true, file_size_limit: "26214400" },
      { id: "customer-uploads", public: false, file_size_limit: "10485760" },
      { id: "payment-proofs", public: false, file_size_limit: "10485760" },
      { id: "product-images", public: true, file_size_limit: "26214400" },
    ]);
  });
  it("anon and customers cannot read, upload to, or delete private files", async () => {
    for (const a of [() => s.anon(), () => s.user(f.u.custA), () => s.user(f.u.nobody)]) {
      await a();
      expect((await s.q("select count(*)::int n from storage.objects where bucket_id in ('payment-proofs','customer-uploads')")).rows[0]).toEqual({ n: 0 });
      await s.denied("insert into storage.objects (bucket_id, name) values ('payment-proofs','hack.jpg')");
      await s.noRows("delete from storage.objects where bucket_id='payment-proofs'");
    }
  });
  it("only payment reviewers / storage admins read proofs; nobody but the server deletes them", async () => {
    await s.user(f.u.finance);
    expect((await s.q("select count(*)::int n from storage.objects where bucket_id='payment-proofs'")).rows[0]).toEqual({ n: 1 });
    await s.noRows("delete from storage.objects where bucket_id='payment-proofs'");
    await s.user(f.u.orders);
    expect((await s.q("select count(*)::int n from storage.objects where bucket_id='payment-proofs'")).rows[0]).toEqual({ n: 0 });
    await s.user(f.u.superAdmin);
    await s.noRows("delete from storage.objects where bucket_id='payment-proofs'");
  });
  it("product images are writable only by catalog managers; private buckets never by staff browsers", async () => {
    await s.user(f.u.support);
    await s.denied("insert into storage.objects (bucket_id, name) values ('product-images','x.jpg')");
    await s.user(f.u.admin);
    await s.q("insert into storage.objects (bucket_id, name) values ('product-images','x.jpg')");
    await s.denied("insert into storage.objects (bucket_id, name) values ('payment-proofs','x.jpg')");
  });
});

describe("storefront availability function (public)", () => {
  const status = async (ids: string[]) =>
    (await s.q<{ variant_id: string; in_stock: boolean; low_stock: boolean; max_qty: number }>(
      "select * from public.variant_stock_status($1::uuid[])", [ids])).rows;

  it("anonymous visitors can check availability but see no exact stock above 20", async () => {
    await s.service();
    await s.q("select adjust_stock($1, 500, 'RECEIVE')", [f.variant]);
    await s.anon();
    expect(await status([f.variant])).toEqual([{ variant_id: f.variant, in_stock: true, low_stock: false, max_qty: 20 }]);
  });
  it("reports out-of-stock and low-stock correctly", async () => {
    await s.anon();
    expect((await status([f.variant]))[0]).toMatchObject({ in_stock: false, low_stock: false, max_qty: 0 });
    await s.service();
    await s.q("select adjust_stock($1, 3, 'RECEIVE')", [f.variant]);
    await s.anon();
    expect((await status([f.variant]))[0]).toMatchObject({ in_stock: true, low_stock: true, max_qty: 3 });
  });
  it("hidden/inactive products and unknown ids reveal nothing", async () => {
    await s.su();
    const hiddenVariant = (await s.q<{ id: string }>("select id from public.product_variants where sku='SKU-H'")).rows[0].id;
    await s.anon();
    expect(await status([hiddenVariant, "00000000-0000-4000-8000-00000000dead"])).toEqual([]);
    await s.su();
    await s.q("update public.product_variants set is_active=false where id=$1", [f.variant]);
    await s.anon();
    expect(await status([f.variant])).toEqual([]);
  });
  it("is bounded: refuses oversized lookups", async () => {
    await s.anon();
    const many = Array.from({ length: 101 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
    expect(await status(many)).toEqual([]);
  });
  it("anon still cannot read the inventory table itself", async () => {
    await s.anon();
    await s.denied("select * from public.inventory");
  });
  it("website content: only active blocks (hero, about, footer) are public; retired blocks and testimonials/offers stay hidden", async () => {
    await s.anon();
    const keys = (await s.q<{ key: string }>("select key from public.website_content order by key")).rows.map((r) => r.key);
    expect(keys).toEqual(["home.hero", "home.hero_slider", "site.about", "site.footer"]);   // retired blocks are inactive, so anon cannot see them
  });
});
