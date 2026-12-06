import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizePhone, waDigits } from "@/lib/checkout/phone";
import { readConfig, sendTemplate, sendText, type SendResult, type WaConfig } from "@/lib/whatsapp/client";
import { render, templateParams, type Vars } from "@/lib/whatsapp/templates";

export type Db = SupabaseClient;
export type Deps = { cfg: WaConfig; fetchImpl?: typeof fetch; now?: () => number };
export type Conversation = { id: string; wa_id: string; customer_id: string | null; display_name: string | null; bot_paused: boolean; needs_human: boolean; last_inbound_at: string | null };

export function waEnv() {
  const e = process.env;
  return { config: readConfig(e), appSecret: e.WHATSAPP_APP_SECRET || undefined, verifyToken: e.WHATSAPP_VERIFY_TOKEN || undefined, cronSecret: e.CRON_SECRET || undefined };
}
export const toE164 = (waId: string) => `+${waId}`;
export const toWaId = (phone: string): string | null => { const n = normalizePhone(phone); return n ? waDigits(n) : null; };

/** Reads a template (language first, English as fallback). Returns null when missing or switched off. */
export async function loadTemplate(db: Db, key: string, locale: string): Promise<{ body: string; waName: string | null; locale: "en" | "ar" } | null> {
  const { data } = await db.from("message_templates").select("locale, body, wa_template_name, is_active").eq("key", key).in("locale", [locale, "en"]);
  const row = data?.find((r) => r.locale === locale) ?? data?.find((r) => r.locale === "en");
  if (!row || !row.is_active) return null;
  return { body: row.body as string, waName: (row.wa_template_name as string | null) || null, locale: row.locale as "en" | "ar" };
}

/** Sends free text (inside the 24 h window) or an approved template, and records exactly what happened in whatsapp_messages. */
export async function deliver(db: Db, d: Deps, conv: Pick<Conversation, "id" | "wa_id">, msg: { text: string; template?: { name: string; lang: string; params: string[] } | null; orderId?: string | null; automated?: boolean; templateKey?: string | null }): Promise<SendResult> {
  const res = msg.template ? await sendTemplate(d.cfg, conv.wa_id, msg.template.name, msg.template.lang, msg.template.params, d.fetchImpl) : await sendText(d.cfg, conv.wa_id, msg.text, d.fetchImpl);
  await db.from("whatsapp_messages").insert({
    conversation_id: conv.id, wa_message_id: res.ok ? res.id : null, direction: "OUT", msg_type: msg.template ? "template" : "text", body: msg.text,
    status: res.ok ? "SENT" : "FAILED", status_updated_at: new Date().toISOString(), order_id: msg.orderId ?? null, error: res.ok ? null : res.error,
    automated: !!msg.automated, template_key: msg.templateKey ?? null,
  });
  if (res.ok) await db.from("whatsapp_conversations").update({ last_message_at: new Date().toISOString() }).eq("id", conv.id);
  return res;
}

/** Automatic replies use a stored text. Replies of the same kind are limited to one per 10 minutes per customer so nothing can loop or spam. */
export async function botReply(db: Db, d: Deps, conv: Conversation, key: string, locale: string, vars: Vars, orderId?: string | null): Promise<boolean> {
  const since = new Date((d.now?.() ?? Date.now()) - 10 * 60 * 1000).toISOString();
  const { count } = await db.from("whatsapp_messages").select("id", { count: "exact", head: true }).eq("conversation_id", conv.id).eq("template_key", key).eq("automated", true).gte("created_at", since);
  if ((count ?? 0) > 0) return false;
  const tpl = await loadTemplate(db, key, locale);
  if (!tpl) return false;
  const res = await deliver(db, d, conv, { text: render(tpl.body, vars), orderId, automated: true, templateKey: key });
  return res.ok;
}
export { templateParams };
