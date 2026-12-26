import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "./harness";
import { Session } from "./helpers";

let s: Session;
beforeAll(async () => { s = new Session(await createDb()); }, 120_000);
beforeEach(async () => { await s.begin(); });
afterEach(async () => { await s.rollback(); });

const add = (id: string) => s.q("insert into public.site_events (event_id, visitor_id, session_id, event) values ($1, 'visitor-1', 'session-1', 'page_view') on conflict (event_id) do nothing", [id]);
const count = async () => Number((await s.q<{ n: string }>("select count(*) n from public.site_events")).rows[0].n);

describe("analytics can never fill the database", () => {
  it("records normally below the ceiling and silently stops above it", async () => {
    await s.service();
    await add("event-0001");
    expect(await count()).toBe(1);
    await s.su();
    await s.q("update pg_catalog.pg_class set reltuples = 400001 where oid = 'public.site_events'::regclass");
    await s.service();
    await add("event-0002");
    expect(await count()).toBe(1);
  });
  it("the daily purge still works, for the server only", async () => {
    await s.service();
    await add("event-0001");
    expect((await s.q<{ n: number }>("select public.site_analytics_purge(180) n")).rows[0].n).toBe(0);
    expect(await count()).toBe(1);
    await s.anon();
    await s.denied("select public.site_analytics_purge(180)");
  });
});
