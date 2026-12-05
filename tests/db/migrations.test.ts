import { describe, expect, it } from "vitest";
import { createDb } from "./harness";

describe("migrations", () => {
  it("apply cleanly in order on an empty database", async () => {
    const db = await createDb();
    const r = await db.query<{ n: string }>("select count(*)::text n from pg_tables where schemaname='public'");
    expect(Number(r.rows[0].n)).toBeGreaterThan(40);
  }, 120_000);
});
