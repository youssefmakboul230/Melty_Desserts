import type { PGlite } from "@electric-sql/pglite";
import { expect } from "vitest";

export type Actor = { id: string | null; role: "anon" | "authenticated" | "service_role" | "postgres" };

export class Session {
  private n = 0;
  constructor(public db: PGlite) {}

  async begin() {
    await this.db.exec("begin");
  }
  async rollback() {
    await this.db.exec("reset role; rollback");
  }

  /** Run as the given actor (RLS + grants apply for anon/authenticated/service_role). */
  async as(a: Actor) {
    await this.db.exec("reset role");
    const claims = a.role === "postgres" ? "" : JSON.stringify({ role: a.role, ...(a.id ? { sub: a.id } : {}) });
    await this.db.query("select set_config('request.jwt.claims', $1, false)", [claims]);
    if (a.role !== "postgres") await this.db.exec(`set role ${a.role}`);
  }
  /** Superuser/migration context (trusted). */
  su() {
    return this.as({ id: null, role: "postgres" });
  }
  user(id: string) {
    return this.as({ id, role: "authenticated" });
  }
  anon() {
    return this.as({ id: null, role: "anon" });
  }
  service() {
    return this.as({ id: null, role: "service_role" });
  }

  async q<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
    const r = await this.db.query<T>(sql, params);
    return { rows: r.rows, count: r.affectedRows ?? r.rows.length };
  }
  /** Statement must fail with an error. Uses a savepoint so the surrounding transaction survives. */
  async denied(sql: string, params: unknown[] = []): Promise<string> {
    const sp = `sp${this.n++}`;
    await this.db.exec(`savepoint ${sp}`);
    try {
      await this.db.query(sql, params);
    } catch (e) {
      await this.db.exec(`rollback to ${sp}`);
      return (e as Error).message;
    }
    await this.db.exec(`rollback to ${sp}`);
    throw new Error(`Expected statement to be rejected but it succeeded: ${sql}`);
  }
  /** Statement must be silently filtered by RLS (0 rows affected). */
  async noRows(sql: string, params: unknown[] = []) {
    const r = await this.q(sql, params);
    expect(r.count, sql).toBe(0);
  }
}

let seq = 0;
export const uid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;

/** Fixture builder (runs as superuser inside the caller's transaction). */
export async function fixtures(s: Session) {
  await s.su();
  const mkUser = async (email: string, roleKey?: string) => {
    const id = uid();
    await s.q("insert into auth.users (id, email) values ($1,$2)", [id, email]);
    if (roleKey)
      await s.q("insert into public.user_roles (user_id, role_id) select $1, id from public.roles where key=$2", [id, roleKey]);
    return id;
  };
  const u = {
    superAdmin: await mkUser("super@x.test", "super_admin"),
    admin: await mkUser("admin@x.test", "admin"),
    orders: await mkUser("orders@x.test", "order_manager"),
    inventory: await mkUser("inv@x.test", "inventory_manager"),
    support: await mkUser("support@x.test", "customer_support"),
    finance: await mkUser("fin@x.test", "finance"),
    custA: await mkUser("a@x.test"),
    custB: await mkUser("b@x.test"),
    nobody: await mkUser("nobody@x.test"),
  };
  const roles: Record<string, number> = {};
  for (const r of (await s.q<{ id: number; key: string }>("select id, key from public.roles")).rows) roles[r.key] = r.id;
  const one = async (sql: string, p: unknown[] = []) => (await s.q<{ id: string }>(sql, p)).rows[0].id;
  const customerA = await one("insert into public.customers (user_id, full_name, phone) values ($1,'Alice','01000000001') returning id", [u.custA]);
  const customerB = await one("insert into public.customers (user_id, full_name, phone) values ($1,'Bob','01000000002') returning id", [u.custB]);
  const product = await one("insert into public.products (slug) values ('dark-box') returning id");
  const hidden = await one("insert into public.products (slug, status) values ('hidden-box','INACTIVE') returning id");
  await s.q("insert into public.product_translations (product_id, locale, name) values ($1,'en','Dark Box'),($2,'en','Hidden')", [product, hidden]);
  const variant = await one("insert into public.product_variants (product_id, sku, price) values ($1,'SKU-1',100) returning id", [product]);
  await s.q("insert into public.product_variants (product_id, sku, price) values ($1,'SKU-H',50)", [hidden]);
  await s.q("insert into public.delivery_zones (name_en,name_ar,fee) values ('Cairo','القاهرة',30)");
  return { u, roles, customerA, customerB, product, hidden, variant };
}

export type Fx = Awaited<ReturnType<typeof fixtures>>;

const ORDER_INSERT = `insert into public.orders (customer_id, status, payment_method, customer_name, phone, delivery_zone_name, address_line, subtotal, delivery_fee, total)
  values ($1, $2, $3, 'Alice', '01000000001', 'Cairo', 'Street 1', 100, 30, 130) returning id`;

/** Creates an order the way trusted server code will (service role). */
export async function makeOrder(s: Session, f: Fx, o: { method?: "COD" | "INSTAPAY"; customer?: string } = {}) {
  const method = o.method ?? "COD";
  await s.service();
  const r = await s.q<{ id: string }>(ORDER_INSERT, [o.customer ?? f.customerA, method === "COD" ? "CONFIRMED" : "AWAITING_PAYMENT", method]);
  const id = r.rows[0].id;
  await s.q(
    "insert into public.order_items (order_id, variant_id, product_id, product_name_en, sku, unit_price, quantity, line_total) values ($1,$2,$3,'Dark Box','SKU-1',100,1,100)",
    [id, f.variant, f.product],
  );
  return id;
}

/** InstaPay order whose proof has been submitted (awaiting verification). */
export async function submittedInstapay(s: Session, f: Fx) {
  const id = await makeOrder(s, f, { method: "INSTAPAY" });
  await s.service();
  await s.q("update public.orders set payment_status='AWAITING_VERIFICATION', status='AWAITING_PAYMENT_VERIFICATION' where id=$1", [id]);
  return id;
}
