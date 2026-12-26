import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "./harness";
import { Session } from "./helpers";

let s: Session;
beforeAll(async () => { s = new Session(await createDb()); }, 120_000);
beforeEach(async () => { await s.begin(); });
afterEach(async () => { await s.rollback(); });

const take = async (key: string, max = 3) => (await s.q<{ ok: boolean }>("select public.take_rate_slot('order', $1, $2, 3600) as ok", [key, max])).rows[0].ok;

describe("rate limit", () => {
  it("stops the same visitor after the limit, without affecting others", async () => {
    await s.service();
    expect([await take("a"), await take("a"), await take("a"), await take("a")]).toEqual([true, true, true, false]);
    expect(await take("b")).toBe(true);
  });
  it("forgets old attempts", async () => {
    await s.su();
    await s.q("insert into public.rate_hits (action, key, created_at) select 'order', 'a', now() - interval '2 days' from generate_series(1, 5)");
    await s.service();
    expect(await take("a")).toBe(true);
    await s.su();
    expect((await s.q("select 1 from public.rate_hits")).rows).toHaveLength(1);
  });
  it("cleans up a little at a time, so no customer waits for a big clean-up", async () => {
    await s.su();
    await s.q("insert into public.rate_hits (action, key, created_at) select 'order', 'old' || g, now() - interval '2 days' from generate_series(1, 50) g");
    await s.service();
    await take("a");
    await s.su();
    expect((await s.q("select 1 from public.rate_hits where key like 'old%'")).rows).toHaveLength(30);
  });
  it("is for the server only", async () => {
    await s.anon();
    await s.denied("select public.take_rate_slot('order', 'a', 1, 60)");
    await s.denied("select * from public.rate_hits");
  });
});
