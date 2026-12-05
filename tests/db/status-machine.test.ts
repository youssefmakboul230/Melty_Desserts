import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { canTransition, type OrderStatus } from "../../src/lib/order-status";
import { createDb } from "./harness";
import { fixtures, makeOrder, Session } from "./helpers";

let db: PGlite;
beforeAll(async () => {
  db = await createDb();
}, 120_000);

// Post-confirmation states are reachable on COD orders without payment gating.
const STATES: OrderStatus[] = ["CONFIRMED", "PREPARING", "READY_FOR_DELIVERY", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"];

describe("TypeScript status machine agrees with the database trigger", () => {
  it("accepts/rejects exactly the same transitions", async () => {
    const s = new Session(db);
    await s.begin();
    try {
      const f = await fixtures(s);
      for (const from of STATES) {
        for (const to of STATES) {
          if (from === to) continue;
          const id = await makeOrder(s, f);
          await s.su();
          await s.db.exec("alter table public.orders disable trigger orders_update_guard");
          await s.q("update public.orders set status=$2, cancellation_reason='seed' where id=$1", [id, from]);
          await s.db.exec("alter table public.orders enable trigger orders_update_guard");
          const sql = "update public.orders set status=$2, cancellation_reason='because' where id=$1";
          let accepted = true;
          await s.db.exec("savepoint t");
          try {
            await s.q(sql, [id, to]);
          } catch {
            accepted = false;
          }
          await s.db.exec("rollback to t");
          expect(accepted, `${from} -> ${to}`).toBe(canTransition(from, to));
        }
      }
    } finally {
      await s.rollback();
    }
  });
});
