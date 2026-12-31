/** Sweep over EVERY table, privileged function and storage bucket as a visitor and as a signed-in non-staff account. */
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "./harness";
import { fixtures, makeOrder, Session } from "./helpers";

let s: Session;
let f: Awaited<ReturnType<typeof fixtures>>;
beforeAll(async () => { s = new Session(await createDb()); }, 120_000);
beforeEach(async () => { await s.begin(); f = await fixtures(s); await makeOrder(s, f, { method: "INSTAPAY" }); await s.su(); });
afterEach(async () => { await s.rollback(); });

/** What anyone may read: the public catalogue and public store information. */
const PUBLIC_TABLES = new Set(["bundle_items", "business_settings", "cancellation_reasons", "categories", "category_translations", "delivery_zones", "offers", "product_categories", "product_images", "product_translations", "product_variants", "products", "website_content"]);
/** A signed-in customer additionally sees rows that are their own. */
const OWN_ROWS = new Set(["carts", "cart_items", "customers", "customer_addresses", "orders", "order_items", "order_status_history", "profiles", "loyalty_accounts", "loyalty_transactions", "notifications"]);

const tables = async () => { await s.su(); return (await s.q<{ t: string }>("select relname as t from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and relkind in ('r','v','m','p') order by 1")).rows.map((r) => r.t); };
async function rowsVisible(table: string): Promise<number> {
  await s.db.exec("savepoint v");
  try { return (await s.q(`select * from public.${table}`)).rows.length; }
  catch { await s.db.exec("rollback to v"); return 0; }
}
/** Runs a write and reports how many rows it changed (0 when refused or filtered out), then undoes it. */
async function changed(sql: string, params: unknown[] = []): Promise<number> {
  await s.db.exec("savepoint w");
  try { return (await s.q(sql, params)).count; }
  catch { return 0; }
  finally { await s.db.exec("rollback to w"); }
}

describe.each([["a visitor", false], ["a signed-in non-staff account", true]] as const)("%s", (_who, signedIn) => {
  const become = () => (signedIn ? s.user(f.u.nobody) : s.anon());

  it("sees only public rows", async () => {
    const leaks: string[] = [];
    for (const t of await tables()) {
      await become();
      const n = await rowsVisible(t);
      if (n && !PUBLIC_TABLES.has(t) && !(signedIn && OWN_ROWS.has(t) && t === "profiles")) leaks.push(`${t}:${n}`);
    }
    expect(leaks).toEqual([]);
    await become();
    expect((await s.q("select 1 from public.business_settings where not is_public")).rows).toHaveLength(0);
  });

  it("cannot update or delete anything", async () => {
    const hits: string[] = [];
    for (const t of await tables()) {
      await s.su();
      const col = (await s.q<{ c: string }>("select attname as c from pg_attribute where attrelid = $1::regclass and attnum > 0 and not attisdropped and attidentity = '' order by attnum limit 1", [`public.${t}`])).rows[0].c;
      await become();
      for (const sql of [`update public.${t} set ${col} = ${col}`, `delete from public.${t}`]) {
        const n = await changed(sql);
        if (n && !(signedIn && (t === "profiles" || t === "carts" || t === "cart_items"))) hits.push(`${sql.split(" ")[0]} ${t}:${n}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it("cannot call any privileged function", async () => {
    await s.su();
    const order = (await s.q<{ id: string }>("select id from public.orders limit 1")).rows[0].id;
    await become();
    const calls = [
      `select public.adjust_order('${order}', 0, null, 'x')`, `select public.edit_order_items('${order}', '[]', '[]')`, `select public.adjust_stock('${f.variant}', 5, 'RECEIVE', 'x', null)`, `select public.set_low_stock_threshold('${f.variant}', 1)`,
      `select public.verify_payment('${order}', 'CONFIRMED', 'x')`, `select public.record_payment_proof('${order}', 'WEBSITE', null, null, null, null, null)`, "select public.place_order('{}'::jsonb)",
      "select public.compute_quote('[]'::jsonb, null, null, null, null)", "select * from public.claim_notifications(1)",
      `select public.loyalty_adjust('${f.customerA}', 100, 'x')`, `select public.loyalty_post('${f.customerA}', null, 'ADJUST', 100, 'x')`, `select public.loyalty_quote('${f.customerA}', 100)`,
      "select * from public.report_summary(current_date, current_date)", "select * from public.report_sales_daily(current_date, current_date)", "select * from public.report_products(current_date, current_date)", "select public.report_breakdown(current_date, current_date)",
      "select public.customer_stats()", "select public.purchase_timing(current_date, current_date)",
      "select * from public.storage_files_all()", "select public.storage_usage()", "select public.storage_browse('', '', null, null, 'new', 0, 5)", "select public.retention_candidates(true)",
      "select public.record_file_deletions('[]'::jsonb, 'MANUAL', null, null, null)", "select public.set_file_exclusion('x', 'x', true)", "select public.database_cleanup(true)",
    ];
    for (const sql of calls) await s.denied(sql);
  });

  it("cannot grant itself a role", async () => {
    await become();
    expect(await changed("insert into public.user_roles (user_id, role_id) values ($1, $2)", [f.u.nobody, f.roles.super_admin])).toBe(0);
    expect(await changed("insert into public.role_permissions (role_id, permission_key) values ($1, 'staff.manage')", [f.roles.admin])).toBe(0);
  });

  it("cannot read or write private files", async () => {
    await s.su();
    for (const b of ["payment-proofs", "customer-uploads", "product-images", "brand-assets"]) await s.q("insert into storage.objects (bucket_id, name) values ($1, 'secret.jpg')", [b]);
    await become();
    expect((await s.q("select 1 from storage.objects")).rows).toHaveLength(0);
    for (const b of ["payment-proofs", "customer-uploads", "product-images", "brand-assets"]) await s.denied("insert into storage.objects (bucket_id, name) values ($1, 'evil.jpg')", [b]);
    await s.noRows("update storage.objects set name = 'x'");
    await s.noRows("delete from storage.objects");
  });
});

it("control: the same probes do see and change data for the owner", async () => {
  await s.user(f.u.superAdmin);
  expect(await rowsVisible("orders")).toBeGreaterThan(0);
  expect(await rowsVisible("audit_logs")).toBeGreaterThan(0);
  expect(await changed("update public.products set slug = slug")).toBeGreaterThan(0);
});
