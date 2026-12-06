import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "./harness";
import { fixtures, makeOrder, Session, type Fx } from "./helpers";

let db: PGlite; let s: Session; let f: Fx;
beforeAll(async () => { db = await createDb(); s = new Session(db); }, 120_000);
beforeEach(async () => { await s.begin(); f = await fixtures(s); });
afterEach(async () => { await s.rollback(); });

const claim = async (n = 20) => { await s.service(); return (await s.q<{ id: string; attempts: number; status: string }>("select id, attempts, status from public.claim_notifications($1)", [n])).rows; };
const status = async (id: string) => { await s.su(); return (await s.q<{ status: string; attempts: number; last_error: string | null }>("select status, attempts, last_error from public.notifications where id=$1", [id])).rows[0]; };
const queue = async () => { await s.su(); return (await s.q<{ id: string }>("select id from public.notifications where channel='WHATSAPP' order by created_at")).rows.map((r) => r.id); };

describe("notification queue claiming", () => {
  it("an order creates a queued message, and claiming marks it as being sent", async () => {
    await makeOrder(s, f);
    const ids = await queue(); expect(ids.length).toBeGreaterThan(0);
    const got = await claim();
    expect(got.map((r) => r.id).sort()).toEqual([...ids].sort());
    expect(got.every((r) => r.status === "SENDING" && r.attempts === 1)).toBe(true);
  });
  it("a claimed message is not handed to a second worker", async () => {
    await makeOrder(s, f);
    expect((await claim()).length).toBeGreaterThan(0);
    expect(await claim()).toHaveLength(0);
  });
  it("respects the limit", async () => {
    await makeOrder(s, f); await makeOrder(s, f); await makeOrder(s, f);
    expect(await claim(2)).toHaveLength(2);
  });
  it("waits for the back-off time, then retries", async () => {
    await makeOrder(s, f);
    const [first] = await claim();
    await s.su(); await s.q("update public.notifications set status='FAILED', next_attempt_at = now() + interval '10 minutes', claimed_at=null where id=$1", [first.id]);
    expect((await claim()).map((r) => r.id)).not.toContain(first.id);
    await s.su(); await s.q("update public.notifications set next_attempt_at = now() - interval '1 minute' where id=$1", [first.id]);
    const again = (await claim()).find((r) => r.id === first.id);
    expect(again?.attempts).toBe(2);
  });
  it("gives up after 5 attempts", async () => {
    await makeOrder(s, f);
    const ids = await queue();
    await s.su(); await s.q("update public.notifications set status='FAILED', attempts=5 where id = any($1)", [ids]);
    expect(await claim()).toHaveLength(0);
  });
  it("takes back a message whose worker crashed (stuck sending for over 5 minutes)", async () => {
    await makeOrder(s, f);
    const [row] = await claim();
    await s.su(); await s.q("update public.notifications set claimed_at = now() - interval '6 minutes' where id=$1", [row.id]);
    expect((await claim()).map((r) => r.id)).toContain(row.id);
  });
  it("never sends messages older than 48 hours: they are skipped", async () => {
    await makeOrder(s, f);
    const [id] = await queue();
    await s.su(); await s.q("update public.notifications set created_at = now() - interval '49 hours' where id=$1", [id]);
    expect((await claim()).map((r) => r.id)).not.toContain(id);
    const st = await status(id); expect(st.status).toBe("SKIPPED"); expect(st.last_error).toMatch(/stale/);
  });
  it("only the server (service role) can claim", async () => {
    await makeOrder(s, f);
    for (const who of ["anon", "customer", "staff"] as const) {
      if (who === "anon") await s.anon(); else if (who === "customer") await s.user(f.u.custA); else await s.user(f.u.admin);
      await s.denied("select * from public.claim_notifications(5)");
    }
  });
});

describe("bot texts and conversation access", () => {
  it("every automatic reply exists in English and Arabic", async () => {
    await s.su();
    const keys = ["bot_menu", "bot_status", "bot_no_order", "bot_handoff", "bot_proof_ok", "bot_proof_nomatch", "bot_media_unsupported"];
    const r = await s.q<{ key: string; locale: string }>("select key, locale from public.message_templates where key = any($1)", [keys]);
    for (const k of keys) for (const l of ["en", "ar"]) expect(r.rows.some((x) => x.key === k && x.locale === l)).toBe(true);
  });
  it("support staff can read and take over chats; customers and anonymous visitors cannot see them", async () => {
    await s.su();
    const c = (await s.q<{ id: string }>("insert into public.whatsapp_conversations (wa_id, display_name) values ('201001234567','Sara') returning id")).rows[0].id;
    await s.q("insert into public.whatsapp_messages (conversation_id, wa_message_id, direction, msg_type, body) values ($1,'wamid.1','IN','text','hello')", [c]);
    await s.user(f.u.support);
    expect((await s.q("select * from public.whatsapp_conversations")).rows).toHaveLength(1);
    expect((await s.q("select * from public.whatsapp_messages")).rows).toHaveLength(1);
    await s.q("update public.whatsapp_conversations set bot_paused = true, needs_human = false where id=$1", [c]);
    await s.user(f.u.custA);
    expect((await s.q("select * from public.whatsapp_conversations")).rows).toHaveLength(0);
    expect((await s.q("select * from public.whatsapp_messages")).rows).toHaveLength(0);
    await s.noRows("update public.whatsapp_conversations set bot_paused = false");
    await s.anon(); await s.denied("select * from public.whatsapp_messages");
  });
  it("staff cannot rewrite message history or forge messages", async () => {
    await s.su();
    const c = (await s.q<{ id: string }>("insert into public.whatsapp_conversations (wa_id) values ('201001234568') returning id")).rows[0].id;
    await s.user(f.u.support);
    await s.denied("insert into public.whatsapp_messages (conversation_id, direction, msg_type, body) values ($1,'OUT','text','fake')", [c]);
    await s.denied("update public.whatsapp_messages set body='x'");
    await s.denied("select * from public.whatsapp_webhook_events");
  });
  it("only template managers edit message texts", async () => {
    await s.user(f.u.admin);
    await s.q("update public.message_templates set wa_template_name = 'melty_order_ready' where key='order_ready' and locale='en'");
    await s.user(f.u.support);
    await s.noRows("update public.message_templates set body = 'hacked'");
  });
  it("the same webhook event key can only be stored once (duplicate protection)", async () => {
    await s.su();
    await s.q("insert into public.whatsapp_webhook_events (event_key, payload) values ('msg:wamid.X','{}')");
    await s.denied("insert into public.whatsapp_webhook_events (event_key, payload) values ('msg:wamid.X','{}')");
    const c = (await s.q<{ id: string }>("insert into public.whatsapp_conversations (wa_id) values ('201001234569') returning id")).rows[0].id;
    await s.q("insert into public.whatsapp_messages (conversation_id, wa_message_id, direction, msg_type) values ($1,'wamid.D','IN','text')", [c]);
    await s.denied("insert into public.whatsapp_messages (conversation_id, wa_message_id, direction, msg_type) values ($1,'wamid.D','IN','text')", [c]);
  });
});
