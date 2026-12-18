import { beforeEach, describe, expect, it } from "vitest";
import { parseWebhook } from "@/lib/whatsapp/parse";
import { handleWebhook } from "@/server/whatsapp/inbound";
import { processQueue } from "@/server/whatsapp/outbound";
import { assignImageToOrder } from "@/server/whatsapp/assign";
import { FakeDb } from "./support/fake-supabase";

const CFG = { token: "TKN", phoneNumberId: "555", version: "v21.0", base: "http://meta.test" };
const PNG: Uint8Array<ArrayBuffer> = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8]);
const TEXTS: [string, string, string][] = [
  ["bot_menu", "en", "Hi {name}, reply 1 or 2."], ["bot_menu", "ar", "اهلا {name}، ابعت 1 او 2."],
  ["bot_status", "en", "Order {order_number}: {status}."], ["bot_status", "ar", "طلب {order_number}: {status}."],
  ["bot_no_order", "en", "No order found."], ["bot_no_order", "ar", "مفيش طلب."],
  ["bot_handoff", "en", "A person will reply."], ["bot_handoff", "ar", "حد هيرد."],
  ["bot_proof_ok", "en", "Got your proof for {order_number}."], ["bot_proof_ok", "ar", "استلمنا الصورة {order_number}."],
  ["bot_proof_nomatch", "en", "Could not match your image."], ["bot_proof_nomatch", "ar", "مقدرناش نربط الصورة."],
  ["bot_media_unsupported", "en", "Only text and images."], ["bot_media_unsupported", "ar", "نص وصور بس."],
  ["order_ready", "en", "Hello {name}, order {order_number} is ready."], ["order_ready", "ar", "اهلا {name}، طلب {order_number} جاهز."],
];

type Sent = { url: string; body: Record<string, unknown> };
let db: FakeDb; let sent: Sent[]; let nextStatus: number; let mediaBytes: Uint8Array<ArrayBuffer>; let n = 0;
const fetchImpl = (async (url: string, init?: RequestInit) => {
  if (url.endsWith("/messages")) {
    sent.push({ url, body: JSON.parse(String(init?.body)) });
    if (nextStatus !== 200) return new Response(JSON.stringify({ error: { code: nextStatus === 401 ? 190 : 1, message: "nope" } }), { status: nextStatus });
    return new Response(JSON.stringify({ messages: [{ id: `wamid.OUT${++n}` }] }), { status: 200 });
  }
  if (url.includes("/file/")) return new Response(mediaBytes, { status: 200 });
  if (/\/\d+$/.test(url)) return new Response(JSON.stringify({ url: "http://meta.test/file/1", mime_type: "image/png", file_size: mediaBytes.length }), { status: 200 });
  return new Response("?", { status: 404 });
}) as unknown as typeof fetch;
const deps = () => ({ cfg: CFG, fetchImpl });

const customerId = "c-1";
function seed() {
  db = new FakeDb(); sent = []; nextStatus = 200; mediaBytes = PNG;
  for (const [key, locale, body] of TEXTS) db.rows("message_templates").push({ key, locale, body, wa_template_name: null, is_active: true });
  db.rows("customers").push({ id: customerId, phone: "+201001234567", whatsapp_number: null, created_at: "2026-01-01" });
  db.rows("orders").push({ id: "o-1", order_number: "MD-10001", status: "PREPARING", payment_method: "COD", customer_locale: "ar", customer_name: "Sara Ali", phone: "+201001234567", customer_id: customerId, created_at: "2026-12-01T10:00:00Z" });
  db.rpcHandlers.record_payment_proof = (a) => {
    const o = db.rows("orders").find((x) => x.id === a.p_order)!;
    if (db.rows("payment_proofs").some((p) => p.order_id === a.p_order && p.sha256 === a.p_sha256)) return { data: null, error: { message: "duplicate key value violates unique constraint" } };
    const row = { id: `proof-${db.rows("payment_proofs").length + 1}`, order_id: a.p_order, source: a.p_source, storage_path: a.p_path, sha256: a.p_sha256, whatsapp_from: a.p_whatsapp_from, whatsapp_message_id: null };
    db.rows("payment_proofs").push(row); o.status = "AWAITING_PAYMENT_VERIFICATION"; return { data: row.id, error: null };
  };
}
let seq = 0;
const text = (body: string, from = "201001234567", id = `wamid.IN${++seq}`) => ({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "555" }, contacts: [{ wa_id: from, profile: { name: "Sara" } }], messages: [{ from, id, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body } }] } }] }] });
const image = (caption?: string, from = "201001234567", id = `wamid.IN${++seq}`) => ({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "555" }, contacts: [{ wa_id: from, profile: { name: "Sara" } }], messages: [{ from, id, timestamp: String(Math.floor(Date.now() / 1000)), type: "image", image: { id: "9001", mime_type: "image/png", ...(caption ? { caption } : {}) } }] } }] }] });
const feed = (payload: unknown) => handleWebhook(db as never, parseWebhook(payload, "555"), deps());
const bodies = () => sent.map((s) => (s.body.text as { body: string } | undefined)?.body);
const conv = () => db.rows("whatsapp_conversations")[0];

beforeEach(seed);

describe("unmatched payment pictures", () => {
  it("staff can attach one to an order: it moves to payment proofs and the order waits for verification", async () => {
    await feed(image());                                       // no InstaPay order is waiting, so it cannot be matched
    const msg = db.rows("whatsapp_messages").find((m) => m.direction === "IN")!;
    expect(msg.storage_bucket).toBe("customer-uploads");
    db.rows("orders").push({ id: "o-2", order_number: "MD-10002", status: "AWAITING_PAYMENT", payment_method: "INSTAPAY", created_at: "2026-12-02T10:00:00Z" });
    expect(await assignImageToOrder(db as never, msg.id as string, "o-2")).toBe("ok");
    expect(msg).toMatchObject({ storage_bucket: "payment-proofs", order_id: "o-2" });
    expect([...db.files.keys()]).toEqual([`payment-proofs/${msg.storage_path}`]);        // moved, not duplicated
    expect(db.rows("orders").find((o) => o.id === "o-2")!.status).toBe("AWAITING_PAYMENT_VERIFICATION");
    expect(await assignImageToOrder(db as never, msg.id as string, "o-2")).toBe("state");   // already attached
  });
});

describe("inbound: customer messages and the assistant", () => {
  it("stores the message, links the customer and answers 'my order status' in Arabic", async () => {
    const r = await feed(text("حالة طلبي"));
    expect(r).toMatchObject({ messages: 1, errors: 0 });
    expect(conv()).toMatchObject({ wa_id: "201001234567", customer_id: customerId, display_name: "Sara" });
    expect(db.rows("whatsapp_messages").filter((m) => m.direction === "IN")).toHaveLength(1);
    expect(bodies()).toEqual(["طلب MD-10001: بنجهّزه."]);
    const out = db.rows("whatsapp_messages").find((m) => m.direction === "OUT")!;
    expect(out).toMatchObject({ automated: true, template_key: "bot_status", status: "SENT", order_id: "o-1" });
  });
  it("a chat that was quiet for 30+ minutes starts over with the menu; a recent one does not", async () => {
    await feed(text("where is my order"));                      // first contact: answered directly
    sent.length = 0; db.rows("whatsapp_messages").length = 0;    // (the assistant never repeats the same kind of reply within 10 minutes)
    conv().last_message_at = new Date(Date.now() - 5 * 60_000).toISOString();
    await feed(text("where is my order"));
    expect(bodies()).toEqual(["Order MD-10001: being prepared."]);          // 5 minutes later: still the same chat
    sent.length = 0; db.rows("whatsapp_messages").length = 0;
    conv().last_message_at = new Date(Date.now() - 45 * 60_000).toISOString();
    await feed(text("where is my order"));
    expect(bodies()).toEqual(["Hi Sara, reply 1 or 2."]);                   // 45 minutes later: new chat, menu first
  });
  it("after a long silence, naming an order, answering '1' or asking for a person still works directly", async () => {
    await feed(text("hello"));
    const quiet = () => { conv().last_message_at = new Date(Date.now() - 60 * 60_000).toISOString(); sent.length = 0; db.rows("whatsapp_messages").length = 0; };
    quiet(); await feed(text("MD-10001"));
    expect(bodies()).toEqual(["Order MD-10001: being prepared."]);
    quiet(); await feed(text("1"));
    expect(bodies()).toEqual(["طلب MD-10001: بنجهّزه."]);                  // no letters in "1": answered in the order's language
    quiet(); await feed(text("agent"));
    expect(bodies()).toEqual(["A person will reply."]);
  });
  it("answers in English when the customer writes English", async () => {
    await feed(text("where is my order"));
    expect(bodies()).toEqual(["Order MD-10001: being prepared."]);
  });
  it("the same webhook delivered twice is processed once", async () => {
    const p = text("1", undefined, "wamid.SAME");
    expect(await feed(p)).toMatchObject({ messages: 1, duplicates: 0 });
    expect(await feed(p)).toMatchObject({ messages: 0, duplicates: 1 });
    expect(sent).toHaveLength(1);
    expect(db.rows("whatsapp_messages").filter((m) => m.direction === "IN")).toHaveLength(1);
  });
  it("never reveals another customer's order", async () => {
    db.rows("orders").push({ id: "o-9", order_number: "MD-10009", status: "DELIVERED", payment_method: "COD", customer_locale: "en", customer_name: "Other", phone: "+201119999999", customer_id: "c-9", created_at: "2026-12-02T10:00:00Z" });
    await feed(text("status of MD-10009"));
    expect(bodies()).toEqual(["No order found."]);
    expect(bodies().join(" ")).not.toContain("MD-10009");
  });
  it("a number with no orders is told so, politely", async () => {
    await feed(text("1", "201555555555"));
    expect(bodies()).toEqual(["مفيش طلب."]);
  });
  it("asking for a person pauses the assistant, flags the chat, and the assistant then stays silent", async () => {
    await feed(text("عايز اتكلم مع موظف"));
    expect(conv()).toMatchObject({ bot_paused: true, needs_human: true });
    expect(bodies()).toEqual(["حد هيرد."]);
    sent.length = 0;
    await feed(text("hello?")); await feed(text("1")); await feed(image());
    expect(sent).toHaveLength(0);
    expect(db.rows("whatsapp_messages").filter((m) => m.direction === "IN")).toHaveLength(4);     // everything is still recorded for staff
    expect(db.rpcCalls.filter((c) => c.name === "record_payment_proof")).toHaveLength(0);
  });
  it("a question it cannot answer is flagged for staff and gets the menu once, not repeatedly", async () => {
    await feed(text("do you make vegan cakes?"));
    expect(conv().needs_human).toBe(true);
    expect(bodies()).toEqual(["Hi Sara, reply 1 or 2."]);
    await feed(text("and gluten free?"));
    expect(sent).toHaveLength(1);
  });
  it("audio and other unsupported media are flagged for a person", async () => {
    const p = text("x"); const m = (p.entry[0].changes[0].value.messages[0]) as Record<string, unknown>;
    m.type = "audio"; m.audio = { id: "777", mime_type: "audio/ogg" }; delete m.text;
    await feed(p);
    expect(conv().needs_human).toBe(true);
    expect(bodies()).toHaveLength(1);
  });
  it("reactions are ignored silently", async () => {
    const p = text("x"); const m = (p.entry[0].changes[0].value.messages[0]) as Record<string, unknown>;
    m.type = "reaction"; m.reaction = { emoji: "👍" }; delete m.text;
    await feed(p);
    expect(sent).toHaveLength(0);
  });
  it("a failed send is recorded on the message, never thrown at Meta", async () => {
    nextStatus = 500;
    const r = await feed(text("1"));
    expect(r.errors).toBe(0);
    expect(db.rows("whatsapp_messages").find((m) => m.direction === "OUT")).toMatchObject({ status: "FAILED" });
  });
});

describe("inbound: payment screenshots", () => {
  beforeEach(() => {
    db.rows("orders").push({ id: "o-2", order_number: "MD-10002", status: "AWAITING_PAYMENT", payment_method: "INSTAPAY", customer_locale: "ar", customer_name: "Sara", phone: "+201001234567", customer_id: customerId, created_at: "2026-12-05T10:00:00Z" });
  });
  it("attaches the screenshot to the one order waiting for payment and moves it to verification", async () => {
    await feed(image());
    const o = db.rows("orders").find((x) => x.id === "o-2")!;
    expect(o.status).toBe("AWAITING_PAYMENT_VERIFICATION");
    const proof = db.rows("payment_proofs")[0];
    expect(proof).toMatchObject({ order_id: "o-2", source: "WHATSAPP", whatsapp_from: "+201001234567" });
    expect(proof.whatsapp_message_id).toMatch(/^wamid\.IN/);
    expect([...db.files.keys()].some((k) => k.startsWith("payment-proofs/o-2/"))).toBe(true);
    expect(db.rows("storage_file_records")[0]).toMatchObject({ category: "payment_proof", order_id: "o-2" });
    expect(bodies()).toEqual(["استلمنا الصورة MD-10002."]);
  });
  it("uses the order number in the caption when there are two waiting orders", async () => {
    db.rows("orders").push({ id: "o-3", order_number: "MD-10003", status: "AWAITING_PAYMENT", payment_method: "INSTAPAY", customer_locale: "ar", customer_name: "Sara", phone: "+201001234567", customer_id: customerId, created_at: "2026-12-06T10:00:00Z" });
    await feed(image("MD-10002"));
    expect(db.rows("payment_proofs")[0].order_id).toBe("o-2");
    expect(db.rows("orders").find((x) => x.id === "o-3")!.status).toBe("AWAITING_PAYMENT");
  });
  it("does not guess when two orders wait and no number was given: staff are asked", async () => {
    db.rows("orders").push({ id: "o-3", order_number: "MD-10003", status: "AWAITING_PAYMENT", payment_method: "INSTAPAY", customer_locale: "ar", customer_name: "Sara", phone: "+201001234567", customer_id: customerId, created_at: "2026-12-06T10:00:00Z" });
    await feed(image());
    expect(db.rows("payment_proofs")).toHaveLength(0);
    expect(conv().needs_human).toBe(true);
    expect(bodies()).toEqual(["مقدرناش نربط الصورة."]);
    expect([...db.files.keys()].every((k) => k.startsWith("customer-uploads/"))).toBe(true);
  });
  it("a screenshot from someone with no waiting order is stored privately for staff", async () => {
    await feed(image(undefined, "201777777777"));
    expect(db.rows("payment_proofs")).toHaveLength(0);
    expect([...db.files.keys()][0]).toMatch(/^customer-uploads\/whatsapp\//);
    expect(db.rows("whatsapp_messages").find((m) => m.direction === "IN")).toMatchObject({ storage_bucket: "customer-uploads" });
    expect(db.rows("whatsapp_conversations")[0].needs_human).toBe(true);
  });
  it("a file that is not really an image is refused (the declared type is never trusted)", async () => {
    mediaBytes = new TextEncoder().encode("<html>not an image at all</html>");
    await feed(image());
    expect(db.rows("payment_proofs")).toHaveLength(0); expect(db.files.size).toBe(0);
    expect(bodies()).toEqual(["نص وصور بس."]);
  });
  it("the same screenshot sent twice is not recorded twice", async () => {
    await feed(image()); 
    db.rows("orders").find((x) => x.id === "o-2")!.status = "AWAITING_PAYMENT";     // staff asked for a new one, customer re-sends the same file
    sent.length = 0;
    await feed(image());
    expect(db.rows("payment_proofs")).toHaveLength(1);
    expect(conv().needs_human).toBe(true);
    expect(db.files.size).toBe(1);                                                   // the second copy was removed again
  });
  it("a storage outage makes the webhook fail so Meta retries, and the retry then succeeds", async () => {
    db.failUpload = 1;
    const p = image(undefined, undefined, "wamid.RETRY");
    expect(await feed(p)).toMatchObject({ errors: 1, messages: 0 });
    expect(db.rows("whatsapp_messages")).toHaveLength(0);
    expect(await feed(p)).toMatchObject({ errors: 0, messages: 1 });
    expect(db.rows("payment_proofs")).toHaveLength(1);
  });
});

describe("delivery receipts", () => {
  const status = (id: string, st: string, error?: object) => ({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "555" }, statuses: [{ id, status: st, recipient_id: "201001234567", timestamp: "1", ...(error ? { errors: [error] } : {}) }] } }] }] });
  beforeEach(() => { db.rows("whatsapp_messages").push({ id: "m1", conversation_id: "x", wa_message_id: "wamid.M1", direction: "OUT", msg_type: "text", status: "SENT" }); });
  it("moves sent -> delivered -> read and never backwards", async () => {
    await feed(status("wamid.M1", "delivered")); expect(db.rows("whatsapp_messages")[0].status).toBe("DELIVERED");
    await feed(status("wamid.M1", "read")); expect(db.rows("whatsapp_messages")[0].status).toBe("READ");
    await feed(status("wamid.M1", "sent")); await feed(status("wamid.M1", "delivered")); expect(db.rows("whatsapp_messages")[0].status).toBe("READ");
  });
  it("records failures with the reason", async () => {
    await feed(status("wamid.M1", "failed", { code: 131047, title: "Re-engagement message" }));
    expect(db.rows("whatsapp_messages")[0]).toMatchObject({ status: "FAILED", error: "131047 Re-engagement message" });
  });
  it("ignores receipts for messages it does not know and repeated receipts", async () => {
    expect(await feed(status("wamid.UNKNOWN", "read"))).toMatchObject({ errors: 0 });
    await feed(status("wamid.M1", "read")); expect(await feed(status("wamid.M1", "read"))).toMatchObject({ duplicates: 1 });
  });
});

describe("outbound: customer notifications", () => {
  const queue = (extra: Record<string, unknown> = {}) => db.rows("notifications").push({ id: `n${db.rows("notifications").length + 1}`, order_id: "o-1", customer_id: customerId, channel: "WHATSAPP", template_key: "order_ready", locale: "ar", payload: { name: "Sara", order_number: "MD-10001" }, status: "PENDING", attempts: 0, created_at: new Date().toISOString(), next_attempt_at: null, claimed_at: null, ...extra });
  beforeEach(() => {
    db.rpcHandlers.claim_notifications = () => {
      const due = db.rows("notifications").filter((x) => ["PENDING", "FAILED"].includes(x.status as string) && (x.attempts as number) < 5 && (!x.next_attempt_at || String(x.next_attempt_at) <= new Date().toISOString()));
      for (const r of due) { r.status = "SENDING"; r.attempts = (r.attempts as number) + 1; }
      return { data: due.map((r) => ({ ...r })), error: null };
    };
  });
  const note = () => db.rows("notifications")[0];
  it("outside the 24 h window it needs an approved template, and sends it with ordered parameters", async () => {
    for (const r of db.rows("message_templates")) if (r.key === "order_ready") r.wa_template_name = `melty_order_ready_${r.locale}`;
    queue();
    expect(await processQueue(db as never, deps())).toMatchObject({ claimed: 1, sent: 1 });
    expect(sent[0].body).toMatchObject({ type: "template", to: "201001234567", template: { name: "melty_order_ready_ar", language: { code: "ar" }, components: [{ type: "body", parameters: [{ text: "Sara" }, { text: "MD-10001" }] }] } });
    expect(note()).toMatchObject({ status: "SENT", last_error: null });
    expect(db.rows("whatsapp_messages")[0]).toMatchObject({ direction: "OUT", status: "SENT", automated: true, template_key: "order_ready", order_id: "o-1" });
    expect(note().whatsapp_message_id).toBe(db.rows("whatsapp_messages")[0].id);
  });
  it("inside the window it sends plain text, in the customer's language", async () => {
    db.rows("whatsapp_conversations").push({ id: "cv", wa_id: "201001234567", last_inbound_at: new Date(Date.now() - 3600_000).toISOString(), bot_paused: false });
    queue();
    await processQueue(db as never, deps());
    expect(sent[0].body).toMatchObject({ type: "text", text: { body: "اهلا Sara، طلب MD-10001 جاهز." } });
  });
  it("outside the window with no approved template name: fails clearly and is not retried", async () => {
    queue();
    expect(await processQueue(db as never, deps())).toMatchObject({ failed: 1, sent: 0 });
    expect(sent).toHaveLength(0);
    expect(note()).toMatchObject({ status: "FAILED", attempts: 5 });
    expect(String(note().last_error)).toMatch(/template/i);
  });
  it("a temporary Meta outage is retried later with back-off, then given up after 5 tries", async () => {
    db.rows("whatsapp_conversations").push({ id: "cv", wa_id: "201001234567", last_inbound_at: new Date().toISOString(), bot_paused: false });
    queue(); nextStatus = 503;
    expect(await processQueue(db as never, deps())).toMatchObject({ retry: 1 });
    expect(note()).toMatchObject({ status: "FAILED", attempts: 1 });
    expect(Date.parse(String(note().next_attempt_at))).toBeGreaterThan(Date.now());
    expect(await processQueue(db as never, deps())).toMatchObject({ claimed: 0 });          // not due yet
    for (let i = 0; i < 4; i++) { note().next_attempt_at = null; await processQueue(db as never, deps()); }
    expect(note()).toMatchObject({ status: "FAILED", attempts: 5, next_attempt_at: null });
    note().next_attempt_at = null;
    expect(await processQueue(db as never, deps())).toMatchObject({ claimed: 0 });          // finished: never retried again
  });
  it("a rejected token is permanent (no pointless retries)", async () => {
    db.rows("whatsapp_conversations").push({ id: "cv", wa_id: "201001234567", last_inbound_at: new Date().toISOString(), bot_paused: false });
    queue(); nextStatus = 401;
    expect(await processQueue(db as never, deps())).toMatchObject({ failed: 1 });
    expect(note().attempts).toBe(5);
  });
  it("skips customers with no usable number and messages whose text is missing or switched off", async () => {
    db.rows("orders")[0].phone = "12345"; queue();
    expect(await processQueue(db as never, deps())).toMatchObject({ skipped: 1 });
    expect(note().last_error).toMatch(/number/);
    db.rows("orders")[0].phone = "+201001234567";
    queue({ template_key: "nope" }); await processQueue(db as never, deps());
    expect(db.rows("notifications")[1]).toMatchObject({ status: "SKIPPED" });
    expect(sent).toHaveLength(0);
  });
  it("does nothing when nothing is queued", async () => {
    expect(await processQueue(db as never, deps())).toMatchObject({ claimed: 0, sent: 0 });
  });
});

describe("the owner's master switches", () => {
  const set = (value: Record<string, boolean>) => db.rows("business_settings").push({ key: "whatsapp_automation", value });
  it("assistant off: no reply at all, the chat waits for a person, nothing is lost", async () => {
    set({ replies: false });
    await feed(text("1")); await feed(text("عايز اتكلم مع موظف"));
    expect(sent).toHaveLength(0);
    expect(conv()).toMatchObject({ needs_human: true, bot_paused: false });                 // per-chat state untouched, so switching on resumes normally
    expect(db.rows("whatsapp_messages").filter((m) => m.direction === "IN")).toHaveLength(2);
  });
  it("assistant off: a payment screenshot is saved for staff to see but no order is changed", async () => {
    set({ replies: false });
    db.rows("orders").push({ id: "o-2", order_number: "MD-10002", status: "AWAITING_PAYMENT", payment_method: "INSTAPAY", customer_locale: "ar", customer_name: "Sara", phone: "+201001234567", customer_id: customerId, created_at: "2026-12-05T10:00:00Z" });
    await feed(image());
    expect(sent).toHaveLength(0);
    expect(db.rpcCalls).toHaveLength(0);
    expect(db.rows("orders").find((o) => o.id === "o-2")!.status).toBe("AWAITING_PAYMENT");
    expect(db.rows("whatsapp_messages")[0]).toMatchObject({ storage_bucket: "customer-uploads" });
  });
  it("switching the assistant back on makes it answer again", async () => {
    set({ replies: false }); await feed(text("1")); expect(sent).toHaveLength(0);
    db.rows("business_settings")[0].value = { replies: true };
    await feed(text("1")); expect(sent).toHaveLength(1);
  });
  it("order messages off: queued messages are dropped, never sent later", async () => {
    set({ order_messages: false });
    db.rpcHandlers.claim_notifications = () => ({ data: db.rows("notifications").filter((x) => x.status === "PENDING").map((r) => { r.status = "SENDING"; return { ...r }; }), error: null });
    db.rows("notifications").push({ id: "n1", order_id: "o-1", customer_id: customerId, channel: "WHATSAPP", template_key: "order_ready", locale: "ar", payload: {}, status: "PENDING", attempts: 0 });
    expect(await processQueue(db as never, deps())).toMatchObject({ claimed: 1, skipped: 1, sent: 0 });
    expect(sent).toHaveLength(0);
    expect(db.rows("notifications")[0].status).toBe("SKIPPED");
  });
  it("the two switches are independent", async () => {
    set({ order_messages: false });
    await feed(text("1"));
    expect(sent).toHaveLength(1);                                                            // replies still on
  });
});
