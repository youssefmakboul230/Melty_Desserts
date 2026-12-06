import "server-only";
import { backoffMinutes, MAX_ATTEMPTS, windowOpen } from "@/lib/whatsapp/retry";
import { render, templateParams, type Vars } from "@/lib/whatsapp/templates";
import { OFF_REASON, readAutomation } from "./settings";
import { deliver, loadTemplate, toWaId, type Db, type Deps } from "./shared";

export type QueueResult = { claimed: number; sent: number; retry: number; failed: number; skipped: number };
type Note = { id: string; order_id: string | null; customer_id: string | null; template_key: string; locale: string; payload: Vars; attempts: number };

/** Sends queued customer notifications (order confirmed, preparing, out for delivery...). Safe to run from several places at once. */
export async function processQueue(db: Db, d: Deps, limit = 20): Promise<QueueResult> {
  const res: QueueResult = { claimed: 0, sent: 0, retry: 0, failed: 0, skipped: 0 };
  const { data, error } = await db.rpc("claim_notifications", { p_limit: limit });
  if (error) throw new Error(`claim failed: ${error.message}`);
  const rows = (data ?? []) as Note[];
  res.claimed = rows.length;
  if (rows.length && !(await readAutomation(db)).orderMessages) {
    // Switched off by the owner: drop them (not "later"), so switching back on never floods customers with old news.
    await db.from("notifications").update({ status: "SKIPPED", last_error: OFF_REASON, claimed_at: null }).in("id", rows.map((r) => r.id));
    res.skipped = rows.length;
    return res;
  }
  for (const n of rows) {
    const outcome = await sendOne(db, d, n).catch((e: Error) => ({ kind: "retry" as const, error: `unexpected: ${e.message}`.slice(0, 300) }));
    const now = d.now?.() ?? Date.now();
    if (outcome.kind === "sent") { res.sent++; await db.from("notifications").update({ status: "SENT", sent_at: new Date(now).toISOString(), last_error: null, whatsapp_message_id: outcome.messageId, claimed_at: null }).eq("id", n.id); }
    else if (outcome.kind === "skip") { res.skipped++; await db.from("notifications").update({ status: "SKIPPED", last_error: outcome.error, claimed_at: null }).eq("id", n.id); }
    else if (outcome.kind === "fail" || n.attempts >= MAX_ATTEMPTS) { res.failed++; await db.from("notifications").update({ status: "FAILED", attempts: MAX_ATTEMPTS, last_error: outcome.error, next_attempt_at: null, claimed_at: null }).eq("id", n.id); }
    else { res.retry++; await db.from("notifications").update({ status: "FAILED", last_error: outcome.error, next_attempt_at: new Date(now + backoffMinutes(n.attempts) * 60_000).toISOString(), claimed_at: null }).eq("id", n.id); }
  }
  return res;
}

type Outcome = { kind: "sent"; messageId: string | null } | { kind: "skip" | "fail" | "retry"; error: string };

async function sendOne(db: Db, d: Deps, n: Note): Promise<Outcome> {
  // 1. who to write to
  let phone: string | null = null;
  if (n.order_id) phone = (await db.from("orders").select("phone").eq("id", n.order_id).maybeSingle()).data?.phone ?? null;
  if (!phone && n.customer_id) { const c = (await db.from("customers").select("phone, whatsapp_number").eq("id", n.customer_id).maybeSingle()).data; phone = c?.whatsapp_number ?? c?.phone ?? null; }
  const waId = phone ? toWaId(phone) : null;
  if (!waId) return { kind: "skip", error: "no valid WhatsApp number for this customer" };

  // 2. what to say
  const tpl = await loadTemplate(db, n.template_key, n.locale);
  if (!tpl) return { kind: "skip", error: `message text "${n.template_key}" is missing or switched off` };
  const vars = n.payload ?? {};
  const text = render(tpl.body, vars);

  // 3. conversation (created on first contact so the thread shows in the inbox)
  let { data: conv } = await db.from("whatsapp_conversations").select("id, wa_id, last_inbound_at, bot_paused").eq("wa_id", waId).maybeSingle();
  if (!conv) {
    const ins = await db.from("whatsapp_conversations").insert({ wa_id: waId, customer_id: n.customer_id }).select("id, wa_id, last_inbound_at, bot_paused").single();
    conv = ins.data ?? (await db.from("whatsapp_conversations").select("id, wa_id, last_inbound_at, bot_paused").eq("wa_id", waId).single()).data;
  }
  if (!conv) return { kind: "retry", error: "could not open conversation" };

  // 4. free text only inside the 24 h window; otherwise an approved template is required
  const open = windowOpen(conv.last_inbound_at, d.now?.() ?? Date.now());
  const useTemplate = !open;
  if (useTemplate && !tpl.waName) return { kind: "fail", error: "24 h window closed and no approved WhatsApp template name is set for this message (Admin > WhatsApp > Message texts)" };
  const r = await deliver(db, d, conv, { text, orderId: n.order_id, automated: true, templateKey: n.template_key, template: useTemplate ? { name: tpl.waName!, lang: tpl.locale, params: templateParams(tpl.body, vars) } : null });
  if (r.ok) {
    const { data: row } = await db.from("whatsapp_messages").select("id").eq("wa_message_id", r.id).maybeSingle();
    return { kind: "sent", messageId: row?.id ?? null };
  }
  return { kind: r.retryable ? "retry" : "fail", error: r.error };
}
