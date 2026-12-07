import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { createDb } from "./harness";

it("supabase/post_apply_checks.sql reports PASS for every check on a freshly migrated database", async () => {
  const db = await createDb();
  const sql = readFileSync(path.resolve(__dirname, "../../supabase/post_apply_checks.sql"), "utf8");
  const rows = (await db.query<{ check: string; result: string }>(sql)).rows;
  expect(rows.length).toBeGreaterThanOrEqual(9);
  expect(rows.filter((r) => r.result !== "PASS")).toEqual([]);
}, 120_000);

it("bootstrap script grants super_admin only to the named, existing user", async () => {
  const db = await createDb();
  await db.exec("insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000aa','owner@example.com')");
  const sql = readFileSync(path.resolve(__dirname, "../../supabase/bootstrap_super_admin.sql"), "utf8").replace("REPLACE_WITH_YOUR_EMAIL@example.com", "owner@example.com");
  const results = await db.exec(sql);
  const last = results[results.length - 1].rows as { email: string; role: string }[];
  expect(last).toEqual([{ email: "owner@example.com", role: "super_admin" }]);
}, 120_000);
