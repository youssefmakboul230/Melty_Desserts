import { noteUploadFailure } from "@/server/upload-failures";
import "server-only";
import { randomUUID } from "node:crypto";
import { detectImage, MAX_PROOF_BYTES } from "@/lib/checkout/proof-file";
import { downloadMedia } from "@/lib/whatsapp/client";
import { classify, extractOrderNumber } from "@/lib/whatsapp/intent";
import type { InboundMessage, ParsedWebhook, StatusUpdate } from "@/lib/whatsapp/parse";
import { ORDER_STATUS_TEXT } from "@/lib/whatsapp/templates";
import { readAutomation } from "./settings";
import { botReply, toE164, type Conversation, type Db, type Deps } from "./shared";

export type WebhookResult = { messages: number; statuses: number; duplicates: number; errors: number };

// ---------------------------------------------------------------- duplicate protection
/** Returns true when this event still needs processing. The same event delivered twice (Meta retries) is processed once. */
async function claimEvent(db: Db, key: string, summary: object): Promise<boolean> {
  const ins = await db.from("whatsapp_webhook_events").insert({ event_key: key, payload: summary });
  if (!ins.error) return true;
  if (ins.error.code !== "23505") throw new Error(ins.error.message);
  const ex = await db.from("whatsapp_webhook_events").select("processed_at").eq("event_key", key).maybeSingle();
  return !ex.data?.processed_at;                         // seen before but never finished (we crashed): do it now
}
const finishEvent = (db: Db, key: string, error?: string) => db.from("whatsapp_webhook_events").update({ processed_at: new Date().toISOString(), error: error ?? null }).eq("event_key", key);

export async function handleWebhook(db: Db, parsed: ParsedWebhook, d: Deps): Promise<WebhookResult> {
  const out: WebhookResult = { messages: 0, statuses: 0, duplicates: 0, errors: 0 };
  for (const m of parsed.messages) {
    const key = `msg:${m.id}`;
    try {
      if (!(await claimEvent(db, key, { kind: "message", id: m.id, type: m.type, at: m.timestamp }))) { out.duplicates++; continue; }
      await processMessage(db, m, d);
      await finishEvent(db, key); out.messages++;
    } catch (e) { out.errors++; await db.from("whatsapp_webhook_events").update({ error: (e as Error).message.slice(0, 300) }).eq("event_key", key); }       // processed_at stays empty: Meta's retry will try again
  }
  for (const s of parsed.statuses) {
    const key = `st:${s.id}:${s.status}`;
    try {
      if (!(await claimEvent(db, key, { kind: "status", id: s.id, status: s.status }))) { out.duplicates++; continue; }
      await processStatus(db, s);
      await finishEvent(db, key); out.statuses++;
    } catch (e) { out.errors++; await db.from("whatsapp_webhook_events").update({ error: (e as Error).message.slice(0, 300) }).eq("event_key", key); }
  }
  return out;
}

// ---------------------------------------------------------------- delivery receipts
const RANK = { RECEIVED: 0, SENT: 1, DELIVERED: 2, READ: 3, FAILED: 4 } as const;
async function processStatus(db: Db, s: StatusUpdate) {
  const { data: msg } = await db.from("whatsapp_messages").select("id, status").eq("wa_message_id", s.id).maybeSingle();
  if (!msg) return;                                      // a receipt for a message we do not know: nothing to update
  const next = s.status.toUpperCase() as keyof typeof RANK;
  const cur = msg.status as keyof typeof RANK;
  if (next !== "FAILED" && RANK[next] <= RANK[cur]) return;          // receipts can arrive out of order: never go backwards
  await db.from("whatsapp_messages").update({ status: next, status_updated_at: new Date().toISOString(), error: s.error }).eq("id", msg.id);
}

// ---------------------------------------------------------------- inbound messages
async function findCustomer(db: Db, e164: string): Promise<string | null> {
  const { data } = await db.from("customers").select("id").or(`phone.eq.${e164},whatsapp_number.eq.${e164}`).order("created_at", { ascending: false }).limit(1);
  return data?.[0]?.id ?? null;
}
/** After this much silence (either side) a returning customer is treated as starting a new chat and gets the menu again. */
const NEW_CHAT_MS = 30 * 60 * 1000;

async function upsertConversation(db: Db, m: InboundMessage, at: string): Promise<{ conv: Conversation; prevAt: string | null }> {
  const cols = "id, wa_id, customer_id, display_name, bot_paused, needs_human, last_inbound_at, last_message_at";
  let { data: c } = await db.from("whatsapp_conversations").select(cols).eq("wa_id", m.from).maybeSingle();
  const prevAt: string | null = (c as { last_message_at?: string | null } | null)?.last_message_at ?? null;     // null = first contact ever
  if (!c) {
    const ins = await db.from("whatsapp_conversations").insert({ wa_id: m.from, display_name: m.name, customer_id: await findCustomer(db, toE164(m.from)), last_inbound_at: at, last_message_at: at }).select(cols).single();
    if (ins.error && ins.error.code !== "23505") throw new Error(ins.error.message);
    c = ins.data ?? (await db.from("whatsapp_conversations").select(cols).eq("wa_id", m.from).single()).data;
  }
  const patch: Record<string, unknown> = { last_inbound_at: at, last_message_at: at };
  if (m.name && m.name !== c!.display_name) patch.display_name = m.name;
  if (!c!.customer_id) { const cid = await findCustomer(db, toE164(m.from)); if (cid) patch.customer_id = cid; }
  const up = await db.from("whatsapp_conversations").update(patch).eq("id", c!.id).select(cols).single();
  return { conv: up.data as Conversation, prevAt };
}
const hasArabic = (s: string) => /[\u0600-\u06FF]/.test(s);
const pickLocale = (text: string, orderLocale?: string | null) => (hasArabic(text) ? "ar" : /[a-z]/i.test(text) ? "en" : orderLocale === "en" ? "en" : "ar");

type OrderLite = { id: string; order_number: string; status: string; payment_method: string; customer_locale: string | null; customer_name: string };
async function ordersFor(db: Db, e164: string, customerId: string | null): Promise<OrderLite[]> {
  const cols = "id, order_number, status, payment_method, customer_locale, customer_name";
  const filter = customerId ? `phone.eq.${e164},customer_id.eq.${customerId}` : `phone.eq.${e164}`;
  const { data } = await db.from("orders").select(cols).or(filter).order("created_at", { ascending: false }).limit(20);
  return (data ?? []) as OrderLite[];
}

async function processMessage(db: Db, m: InboundMessage, d: Deps) {
  const ts = m.timestamp > 0 && m.timestamp * 1000 <= (d.now?.() ?? Date.now()) + 60_000 ? new Date(m.timestamp * 1000).toISOString() : new Date(d.now?.() ?? Date.now()).toISOString();
  const { conv, prevAt } = await upsertConversation(db, m, ts);
  const nowMs = d.now?.() ?? Date.now();
  const newChat = prevAt !== null && nowMs - Date.parse(prevAt) >= NEW_CHAT_MS;      // a first contact is answered directly, as before
  const ins = await db.from("whatsapp_messages").insert({
    conversation_id: conv.id, wa_message_id: m.id, direction: "IN", msg_type: m.type, body: m.text ?? m.caption, media_id: m.mediaId, media_mime: m.mime, status: "RECEIVED",
  }).select("id").single();
  if (ins.error) { if (ins.error.code === "23505") return; throw new Error(ins.error.message); }       // the message itself is a duplicate
  const messageRowId = ins.data.id as string;
  try { await automate(db, d, m, conv, messageRowId, newChat); }
  catch (e) { await db.from("whatsapp_messages").delete().eq("id", messageRowId); throw e; }       // undo, so Meta's retry processes the message again from scratch
}

async function automate(db: Db, d: Deps, m: InboundMessage, conv: Conversation, messageRowId: string, newChat = false) {
  if (m.type === "reaction") return;

  const flag = (extra: Record<string, unknown> = {}) => db.from("whatsapp_conversations").update({ needs_human: true, ...extra }).eq("id", conv.id);
  // A person is handling this chat, or the owner switched the assistant off: stay completely silent and change no order.
  // Pictures are still saved so that whoever answers can actually see them.
  if (conv.bot_paused || !(await readAutomation(db)).replies) {
    await flag();
    if (m.type === "image") await storeImage(db, d, conv, m, messageRowId);
    return;
  }

  const e164 = toE164(m.from);
  const orders = await ordersFor(db, e164, conv.customer_id);
  const name = (m.name ?? conv.display_name ?? orders[0]?.customer_name ?? "").split(" ")[0];
  const locale = pickLocale(`${m.text ?? ""}${m.caption ?? ""}`, orders[0]?.customer_locale);

  if (m.type === "image") { await handleImage(db, d, conv, m, messageRowId, orders, name, locale); return; }
  if (!m.text) { await flag(); await botReply(db, d, conv, "bot_media_unsupported", locale, { name }); return; }

  const intent = classify(m.text);
  if (intent.kind === "human") { await flag({ bot_paused: true }); await botReply(db, d, conv, "bot_handoff", locale, { name }); return; }
  // A chat that went quiet and comes back starts with the menu, unless the customer already named an order,
  // answered the menu with "1", or asked for a person.
  if (newChat && intent.kind === "status" && !intent.orderNumber && m.text.trim() !== "1") { await botReply(db, d, conv, "bot_menu", locale, { name }); return; }
  if (intent.kind === "status") {
    const wanted = intent.orderNumber ? orders.find((o) => o.order_number === intent.orderNumber) : orders[0];     // only the customer's own orders are ever revealed
    if (!wanted) { await botReply(db, d, conv, "bot_no_order", locale, { name }); return; }
    const st = ORDER_STATUS_TEXT[wanted.status];
    await botReply(db, d, conv, "bot_status", locale, { name, order_number: wanted.order_number, status: st ? st[locale as "en" | "ar"] : wanted.status.toLowerCase() }, wanted.id);
    return;
  }
  if (intent.kind === "unknown") await flag();            // a question the bot cannot answer: staff will see it in the inbox
  await botReply(db, d, conv, "bot_menu", locale, { name });
}

// ---------------------------------------------------------------- pictures and payment screenshots
type Stored = { ok: true; bucket: string; path: string; mime: string; size: number; sha: string } | { ok: false };
/** Downloads the picture from Meta, checks it really is one, and saves it privately. */
async function storeImage(db: Db, d: Deps, conv: Conversation, m: InboundMessage, messageRowId: string, target?: OrderLite): Promise<Stored> {
  if (!m.mediaId) return { ok: false };
  const note = (error: string) => db.from("whatsapp_messages").update({ error }).eq("id", messageRowId);
  const media = await downloadMedia(d.cfg, m.mediaId, MAX_PROOF_BYTES, d.fetchImpl);
  if (!media.ok) { await note(media.error); return { ok: false }; }
  const kind = detectImage(media.bytes);
  if (!kind) { await note("not an image we accept"); return { ok: false }; }
  const sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", media.bytes))].map((x) => x.toString(16).padStart(2, "0")).join("");
  const bucket = target ? "payment-proofs" : "customer-uploads";
  const path = `${target?.id ?? `whatsapp/${conv.id}`}/${randomUUID()}.${kind.ext}`;
  const up = await db.storage.from(bucket).upload(path, media.bytes, { contentType: kind.mime, upsert: false });
  if (up.error) {
    await noteUploadFailure(db, bucket, "whatsapp", up.error.message, media.bytes.length);
    throw new Error(`upload failed: ${up.error.message}`);
  }
  await db.from("storage_file_records").insert({ bucket, path, category: target ? "payment_proof" : "customer_upload", size_bytes: media.bytes.length, mime_type: kind.mime, sha256: sha, order_id: target?.id ?? null });
  await db.from("whatsapp_messages").update({ storage_bucket: bucket, storage_path: path, media_mime: kind.mime, order_id: target?.id ?? null }).eq("id", messageRowId);
  return { ok: true, bucket, path, mime: kind.mime, size: media.bytes.length, sha };
}

async function handleImage(db: Db, d: Deps, conv: Conversation, m: InboundMessage, messageRowId: string, orders: OrderLite[], name: string, locale: string) {
  const pending = orders.filter((o) => o.payment_method === "INSTAPAY" && o.status === "AWAITING_PAYMENT");
  const wantedNo = extractOrderNumber(m.caption ?? "");
  const target = wantedNo ? pending.find((o) => o.order_number === wantedNo) : pending.length === 1 ? pending[0] : undefined;
  const fail = async (key: string) => { await db.from("whatsapp_conversations").update({ needs_human: true }).eq("id", conv.id); await botReply(db, d, conv, key, locale, { name }); };

  if (!m.mediaId) return fail("bot_proof_nomatch");
  const file = await storeImage(db, d, conv, m, messageRowId, target);
  if (!file.ok) return fail("bot_media_unsupported");
  if (!target) return fail("bot_proof_nomatch");
  const rec = await db.rpc("record_payment_proof", { p_order: target.id, p_source: "WHATSAPP", p_path: file.path, p_mime: file.mime, p_size: file.size, p_sha256: file.sha, p_whatsapp_from: toE164(m.from) });
  if (rec.error) {
    await db.storage.from(file.bucket).remove([file.path]);
    await db.from("storage_file_records").delete().eq("bucket", file.bucket).eq("path", file.path);
    await db.from("whatsapp_messages").update({ storage_bucket: null, storage_path: null, error: rec.error.message.slice(0, 200) }).eq("id", messageRowId);
    return fail("bot_proof_nomatch");                    // e.g. the very same screenshot was already sent
  }
  await db.from("payment_proofs").update({ whatsapp_message_id: m.id }).eq("id", rec.data as string);
  await botReply(db, d, conv, "bot_proof_ok", locale, { name, order_number: target.order_number }, target.id);
}
