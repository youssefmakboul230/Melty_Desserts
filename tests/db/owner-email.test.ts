import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, expect, it } from "vitest";
import { createDb } from "./harness";
import { fixtures, makeOrder, Session } from "./helpers";

let db: PGlite;
beforeAll(async () => { db = await createDb(); }, 120_000);

/** The owner email uses the notifications table as it is: this pins what src/server/email/order-emails.ts relies on. */
it("the real table takes one owner-email row per order, and the WhatsApp worker leaves it alone", async () => {
  const s = new Session(db);
  await s.begin();
  const f = await fixtures(s);
  const id = await makeOrder(s, f);
  const insert = "insert into public.notifications (order_id, channel, template_key, locale, status, claimed_at, attempts, dedupe_key) values ($1,'WEBSITE','owner_order_email','ar','SENDING',now() - interval '1 hour',1,$2)";
  await s.q(insert, [id, `${id}:owner_order_email`]);
  await s.denied(insert, [id, `${id}:owner_order_email`]);
  const claimed = (await s.q<{ template_key: string }>("select * from public.claim_notifications(50)")).rows;
  expect(claimed.map((r) => r.template_key)).not.toContain("owner_order_email");
  await s.rollback();
});
