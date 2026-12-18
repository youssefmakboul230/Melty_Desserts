import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "./harness";
import { Session } from "./helpers";

let db: PGlite;
let s: Session;
beforeAll(async () => { db = await createDb(); s = new Session(db); }, 120_000);
beforeEach(async () => { await s.begin(); });
afterEach(async () => { await s.rollback(); });

let n = 0;
const ev = async (visitor: string, session: string, event: string, extra: { product?: string; source?: string; medium?: string; path?: string; ago?: string } = {}) => {
  await s.su();
  await s.q(
    `insert into public.site_events (event_id, visitor_id, session_id, event, path, product, source, medium, first_source, first_medium, device, created_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$7,$8,'mobile', now() - $9::interval)`,
    [`evt-${++n}-xxxxxxxx`, visitor, session, event, extra.path ?? "/en", extra.product ?? null, extra.source ?? null, extra.medium ?? null, extra.ago ?? "0 seconds"],
  );
};
const report = async () => {
  await s.service();
  return (await s.q<{ r: Record<string, unknown> }>("select public.site_analytics(now() - interval '1 day', now() + interval '1 hour') r")).rows[0].r;
};

describe("first-party analytics", () => {
  it("counts visitors, sessions, page views, bounces and the funnel", async () => {
    await ev("visitor-aaaa", "session-aaa1", "page_view", { source: "instagram", medium: "social" });
    await ev("visitor-aaaa", "session-aaa1", "product_view", { product: "Milk Bar" });
    await ev("visitor-aaaa", "session-aaa1", "add_to_cart", { product: "Milk Bar" });
    await ev("visitor-aaaa", "session-aaa1", "begin_checkout");
    await ev("visitor-bbbb", "session-bbb1", "page_view");
    const r = await report();
    expect(r.totals).toMatchObject({ visitors: 2, sessions: 2, pageviews: 2, bounces: 1, new_visitors: 2, returning_visitors: 0 });
    expect(r.funnel).toEqual({ sessions: 2, product_view: 1, add_to_cart: 1, begin_checkout: 1, order_placed: 0 });
    expect((r.sources as { source: string }[]).find((x) => x.source === "instagram")).toMatchObject({ sessions: 1, carts: 1, checkouts: 1 });
    expect((r.sources as { source: string }[]).find((x) => x.source === "direct")).toMatchObject({ sessions: 1 });
    expect((r.products as unknown[])[0]).toMatchObject({ product: "Milk Bar", views: 1, carts: 1 });
    expect((r.daily as unknown[]).length).toBeGreaterThanOrEqual(1);
  });

  it("a visitor seen before the range is returning", async () => {
    await ev("visitor-old1", "session-old0", "page_view", { ago: "10 days" });
    await ev("visitor-old1", "session-old1", "page_view");
    const r = await report();
    expect(r.totals).toMatchObject({ visitors: 1, new_visitors: 0, returning_visitors: 1 });
  });

  it("a repeated event id is rejected (retries never double count)", async () => {
    await ev("visitor-dupe", "session-dup1", "page_view");
    await s.su();
    await s.denied(`insert into public.site_events (event_id, visitor_id, session_id, event) values ($1,'visitor-dupe','session-dup1','page_view')`, [`evt-${n}-xxxxxxxx`]);
  });

  it("visitors online counts only sessions with a recent heartbeat", async () => {
    await s.service();
    await s.q("select public.site_live_touch('session-live1','visitor-live1','/en','mobile','EG')");
    await s.su();
    await s.q("insert into public.site_live (session_id, visitor_id, last_seen) values ('session-old22','visitor-old22', now() - interval '20 minutes')");
    await s.service();
    const r = (await s.q<{ r: { active: number } }>("select public.site_live_now() r")).rows[0].r;
    expect(r.active).toBe(1);
  });

  it("purge removes old events only", async () => {
    await ev("visitor-keep1", "session-keep1", "page_view");
    await ev("visitor-gone1", "session-gone1", "page_view", { ago: "200 days" });
    await s.service();
    await s.q("select public.site_analytics_purge(180)");
    await s.su();
    expect((await s.q<{ c: number }>("select count(*)::int c from public.site_events")).rows[0].c).toBe(1);
  });

  it("visitors and the public cannot read or call anything", async () => {
    for (const who of ["anon", "user"] as const) {
      if (who === "anon") await s.anon(); else await s.user("00000000-0000-4000-8000-0000000000aa");
      await s.denied("select * from public.site_events");
      await s.denied("select public.site_analytics(now() - interval '1 day', now())");
      await s.denied("select public.site_live_now()");
      await s.denied("insert into public.site_events (event_id, visitor_id, session_id, event) values ('abcdefgh1','abcdefgh1','abcdefgh1','page_view')");
    }
  });
});
