import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { createDb } from "./harness";

let db: PGlite;
beforeAll(async () => {
  db = await createDb();
}, 120_000);

const rows = async <T>(sql: string) => (await db.query<T>(sql)).rows;

describe("schema-wide security invariants (guard against future migrations weakening security)", () => {
  it("every public table has RLS enabled", async () => {
    const r = await rows<{ relname: string }>(
      `select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
       where n.nspname='public' and c.relkind='r' and not c.relrowsecurity`,
    );
    expect(r).toEqual([]);
  });

  it("every SECURITY DEFINER function pins search_path", async () => {
    const r = await rows<{ proname: string }>(
      `select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
       where n.nspname='public' and p.prosecdef
         and not exists (select 1 from unnest(coalesce(p.proconfig,'{}')) c where c like 'search_path=%')`,
    );
    expect(r).toEqual([]);
  });

  it("anon has no write privilege on any table and no access to private tables", async () => {
    const w = await rows<{ table_name: string; privilege_type: string }>(
      `select table_name, privilege_type from information_schema.role_table_grants
       where grantee='anon' and table_schema='public' and privilege_type <> 'SELECT'`,
    );
    expect(w).toEqual([]);
    const sel = (await rows<{ table_name: string }>(
      `select distinct table_name from information_schema.role_table_grants where grantee='anon' and table_schema='public' and privilege_type='SELECT'`,
    )).map((r) => r.table_name).sort();
    expect(sel).toEqual([
      "business_settings", "categories", "category_translations", "delivery_zones", "offers", "product_categories",
      "product_images", "product_options", "product_translations", "product_variants", "products", "website_content",
    ]);
  });

  it("authenticated can never DELETE orders/audit/ledgers/inventory, nor write them directly", async () => {
    const r = await rows<{ table_name: string; privilege_type: string }>(
      `select table_name, privilege_type from information_schema.role_table_grants
       where grantee='authenticated' and table_schema='public'
         and table_name in ('orders','order_items','order_status_history','audit_logs','payment_verification_logs','inventory','inventory_movements',
                            'loyalty_accounts','loyalty_transactions','storage_deletion_logs','whatsapp_webhook_events','order_access_tokens')
         and privilege_type in ('DELETE','TRUNCATE','TRIGGER','REFERENCES')`,
    );
    expect(r).toEqual([]);
    const direct = await rows<{ table_name: string }>(
      `select table_name from information_schema.role_table_grants
       where grantee='authenticated' and table_schema='public' and privilege_type in ('INSERT','UPDATE')
         and table_name in ('inventory','inventory_movements','audit_logs','loyalty_accounts','loyalty_transactions','order_items','order_status_history','storage_deletion_logs','cleanup_runs','order_access_tokens','whatsapp_webhook_events','order_adjustments','order_item_changes')`,
    );
    expect(direct).toEqual([]);
  });

  it("function EXECUTE is an explicit allow-list (PUBLIC has none)", async () => {
    const exec = async (who: string) =>
      (await rows<{ proname: string }>(
        `select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
         where n.nspname='public' and p.prokind='f' and has_function_privilege('${who}', p.oid, 'execute') order by 1`,
      )).map((r) => r.proname);
    expect(await exec("anon")).toEqual(["has_permission", "variant_stock_status"]);
    expect(await exec("authenticated")).toEqual(["adjust_order", "adjust_stock", "customer_stats", "database_cleanup", "edit_order_items", "has_permission", "is_staff", "is_super_admin", "is_trusted_context", "loyalty_adjust", "my_permissions", "purchase_timing", "report_breakdown", "report_products", "report_sales_daily", "report_summary", "retention_candidates", "set_file_exclusion", "set_low_stock_threshold", "set_stock", "storage_browse", "storage_usage", "variant_stock_status", "verify_payment"]);
  });

  it("the seeded permission keys match the TypeScript permission list", async () => {
    const db_keys = (await rows<{ key: string }>("select key from public.permissions order by key")).map((r) => r.key);
    const { PERMISSIONS } = await import("../../src/lib/permissions");
    expect([...PERMISSIONS].sort()).toEqual(db_keys);
  });

  it("every role's permissions are known permission keys (no typos in seed data)", async () => {
    const r = await rows<{ n: number }>(`select count(*)::int n from public.role_permissions rp left join public.permissions p on p.key=rp.permission_key where p.key is null`);
    expect(r[0].n).toBe(0);
  });

  it("no table is a many-to-many junction between products and product_variants (that makes PostgREST embeds ambiguous)", async () => {
    const r = await rows<{ t: string }>(`select c.conrelid::regclass::text t from pg_constraint c where c.contype='p' and c.connamespace='public'::regnamespace
      and exists (select 1 from pg_constraint f1 where f1.conrelid=c.conrelid and f1.contype='f' and f1.confrelid='public.products'::regclass and f1.conkey <@ c.conkey)
      and exists (select 1 from pg_constraint f2 where f2.conrelid=c.conrelid and f2.contype='f' and f2.confrelid='public.product_variants'::regclass and f2.conkey <@ c.conkey)`);
    expect(r).toEqual([]);
  });
});
