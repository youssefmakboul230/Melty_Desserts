"use server";
import { z } from "zod";
import { windowOpen } from "@/lib/whatsapp/retry";
import { field, finish, guard, readLocale, textOf, uuidSchema } from "@/server/admin-guard";
import { staffDb } from "@/server/admin-data";
import { createAdminClient } from "@/server/supabase-admin";
import { deliver, waEnv } from "@/server/whatsapp/shared";
import { processQueue } from "@/server/whatsapp/outbound";
import { AUTOMATION_KEY, OFF_REASON, readAutomation } from "@/server/whatsapp/settings";

/** A person answers a customer from the inbox. Needs whatsapp.reply; free text is only allowed inside WhatsApp's 24 hour window. */
export async function replyAction(f: FormData) {
  const loc = readLocale(f); const id = uuidSchema.safeParse(field(f, "id")); const body = textOf(1500).min(1).safeParse(field(f, "text"));
  if (!id.success) finish("whatsapp", loc, "err", "invalid");
  const path = `whatsapp/${id.data}`;
  if (!body.success) finish(path, loc, "err", "invalid");
  await guard("whatsapp.reply", loc, path, async () => {
    const db = await staffDb();
    const { data: conv } = await db.from("whatsapp_conversations").select("id, wa_id, last_inbound_at").eq("id", id.data).maybeSingle();
    if (!conv) finish(path, loc, "err", "forbidden");
    if (!windowOpen(conv!.last_inbound_at, Date.now())) finish(path, loc, "err", "window");
    const { config } = waEnv();
    if (!config) finish(path, loc, "err", "notconfigured");
    const admin = createAdminClient();
    const res = await deliver(admin, { cfg: config! }, conv!, { text: body.data!, automated: false });
    if (!res.ok) finish(path, loc, "err", "sendfailed");
    // Answering personally means a person is in charge now: the assistant stops until staff switch it back on.
    await admin.from("whatsapp_conversations").update({ bot_paused: true, needs_human: false }).eq("id", id.data);
  });
  finish(path, loc, "ok", "sent");
}

export async function toggleBotAction(f: FormData) {
  const loc = readLocale(f); const id = uuidSchema.safeParse(field(f, "id")); const on = field(f, "bot") === "on";
  if (!id.success) finish("whatsapp", loc, "err", "invalid");
  const path = `whatsapp/${id.data}`;
  await guard("whatsapp.reply", loc, path, async () => {
    const r = await (await staffDb()).from("whatsapp_conversations").update({ bot_paused: !on, ...(on ? { needs_human: false } : {}) }).eq("id", id.data).select("id");
    if (r.error || !r.data?.length) finish(path, loc, "err", "forbidden");
  });
  finish(path, loc, "ok", on ? "botOn" : "botOff");
}

export async function markHandledAction(f: FormData) {
  const loc = readLocale(f); const id = uuidSchema.safeParse(field(f, "id"));
  if (!id.success) finish("whatsapp", loc, "err", "invalid");
  const path = `whatsapp/${id.data}`;
  await guard("whatsapp.reply", loc, path, async () => {
    const r = await (await staffDb()).from("whatsapp_conversations").update({ needs_human: false }).eq("id", id.data).select("id");
    if (r.error || !r.data?.length) finish(path, loc, "err", "forbidden");
  });
  finish(path, loc, "ok", "handled");
}

/** Message texts and the name of the Meta-approved template for each. */
export async function saveTemplateAction(f: FormData) {
  const loc = readLocale(f); const id = uuidSchema.safeParse(field(f, "id"));
  const bodyT = textOf(1000).min(1).safeParse(field(f, "body"));
  const wa = z.string().trim().max(120).regex(/^[a-z0-9_]*$/, "template names use a-z, 0-9 and _").safeParse(field(f, "wa_template_name"));
  if (!id.success || !bodyT.success || !wa.success) finish("whatsapp/templates", loc, "err", "invalid");
  await guard("whatsapp.manage", loc, "whatsapp/templates", async (u) => {
    const r = await (await staffDb()).from("message_templates").update({ body: bodyT.data, wa_template_name: wa.data || null, is_active: f.get("is_active") === "on", updated_by: u.id, updated_at: new Date().toISOString() }).eq("id", id.data).select("id");
    if (r.error || !r.data?.length) finish("whatsapp/templates", loc, "err", "forbidden");
  });
  finish("whatsapp/templates", loc, "ok", "saved");
}

/** Gives failed messages another chance (for example after fixing the template name). */
export async function retryFailedAction(f: FormData) {
  const loc = readLocale(f);
  await guard("whatsapp.manage", loc, "whatsapp", async () => {
    const admin = createAdminClient();
    await admin.from("notifications").update({ status: "PENDING", attempts: 0, next_attempt_at: null, claimed_at: null, last_error: null }).eq("channel", "WHATSAPP").eq("status", "FAILED").gte("created_at", new Date(Date.now() - 47 * 3600 * 1000).toISOString());
    const { config } = waEnv();
    if (config) { try { await processQueue(admin, { cfg: config }, 30); } catch { /* the scheduled run will pick it up */ } }
  });
  finish("whatsapp", loc, "ok", "retried");
}

/** The master switches: automatic replies, and automatic order messages. Turning either off leaves manual replies working. */
export async function setAutomationAction(f: FormData) {
  const loc = readLocale(f);
  const which = z.enum(["replies", "order_messages"]).safeParse(field(f, "which")); const on = field(f, "on") === "1";
  if (!which.success) finish("whatsapp", loc, "err", "invalid");
  await guard("whatsapp.manage", loc, "whatsapp", async (u) => {
    const admin = createAdminClient();
    const cur = await readAutomation(admin);
    const value = { replies: cur.replies, order_messages: cur.orderMessages, [which.data!]: on };
    const r = await admin.from("business_settings").upsert({ key: AUTOMATION_KEY, value, is_public: false, is_sensitive: false, description: "WhatsApp automation switches", updated_by: u.id, updated_at: new Date().toISOString() }, { onConflict: "key" });
    if (r.error) finish("whatsapp", loc, "err", "failed");
    if (which.data === "order_messages" && !on) await admin.from("notifications").update({ status: "SKIPPED", last_error: OFF_REASON }).eq("channel", "WHATSAPP").in("status", ["PENDING", "FAILED"]);
  });
  finish("whatsapp", loc, "ok", "saved");
}
