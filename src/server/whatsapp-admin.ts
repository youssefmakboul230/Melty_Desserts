import "server-only";
import { staffDb } from "@/server/admin-data";
import { createAdminClient } from "@/server/supabase-admin";

export type ConversationRow = { id: string; waId: string; name: string | null; botPaused: boolean; needsHuman: boolean; lastAt: string | null; lastInboundAt: string | null; customerId: string | null; preview: string | null; previewDir: string | null };

export async function listConversations(filter: "all" | "needs"): Promise<ConversationRow[]> {
  const db = await staffDb();
  let q = db.from("whatsapp_conversations").select("id, wa_id, display_name, bot_paused, needs_human, last_message_at, last_inbound_at, customer_id").order("last_message_at", { ascending: false, nullsFirst: false }).limit(100);
  if (filter === "needs") q = q.eq("needs_human", true);
  const { data } = await q;
  const rows = data ?? [];
  const ids = rows.map((r) => r.id as string);
  const last = new Map<string, { body: string | null; direction: string }>();
  if (ids.length) {
    const { data: ms } = await db.from("whatsapp_messages").select("conversation_id, body, direction, msg_type, created_at").in("conversation_id", ids).order("created_at", { ascending: false }).limit(400);
    for (const m of ms ?? []) if (!last.has(m.conversation_id as string)) last.set(m.conversation_id as string, { body: (m.body as string | null) ?? `[${m.msg_type}]`, direction: m.direction as string });
  }
  return rows.map((r) => ({ id: r.id as string, waId: r.wa_id as string, name: r.display_name as string | null, botPaused: !!r.bot_paused, needsHuman: !!r.needs_human, lastAt: r.last_message_at as string | null, lastInboundAt: r.last_inbound_at as string | null, customerId: r.customer_id as string | null, preview: last.get(r.id as string)?.body ?? null, previewDir: last.get(r.id as string)?.direction ?? null }));
}

export type ThreadMessage = { id: string; direction: "IN" | "OUT"; type: string; body: string | null; status: string; error: string | null; automated: boolean; at: string; imageUrl: string | null };
export async function getThread(id: string) {
  const db = await staffDb();
  const { data: conv } = await db.from("whatsapp_conversations").select("id, wa_id, display_name, bot_paused, needs_human, last_inbound_at, customer_id").eq("id", id).maybeSingle();
  if (!conv) return null;
  const { data: ms } = await db.from("whatsapp_messages").select("id, direction, msg_type, body, status, error, automated, created_at, storage_bucket, storage_path").eq("conversation_id", id).order("created_at", { ascending: true }).limit(300);
  const admin = createAdminClient();
  const messages: ThreadMessage[] = [];
  for (const m of ms ?? []) {
    let imageUrl: string | null = null;
    if (m.storage_bucket && m.storage_path && m.msg_type === "image") imageUrl = (await admin.storage.from(m.storage_bucket as string).createSignedUrl(m.storage_path as string, 300)).data?.signedUrl ?? null;
    messages.push({ id: m.id as string, direction: m.direction as "IN" | "OUT", type: m.msg_type as string, body: m.body as string | null, status: m.status as string, error: m.error as string | null, automated: !!m.automated, at: m.created_at as string, imageUrl });
  }
  const { data: orders } = conv.customer_id ? await db.from("orders").select("id, order_number, status").eq("customer_id", conv.customer_id).order("created_at", { ascending: false }).limit(3) : { data: [] };
  return { conv, messages, orders: (orders ?? []) as { id: string; order_number: string; status: string }[] };
}

export async function queueStats() {
  const db = await staffDb();
  const count = async (status: string) => (await db.from("notifications").select("id", { count: "exact", head: true }).eq("channel", "WHATSAPP").eq("status", status)).count ?? 0;
  const [pending, failed, sent] = await Promise.all([count("PENDING"), count("FAILED"), count("SENT")]);
  const { data: bad } = await db.from("notifications").select("id, template_key, last_error, attempts, created_at").eq("channel", "WHATSAPP").eq("status", "FAILED").order("created_at", { ascending: false }).limit(8);
  return { pending, failed, sent, recentFailed: (bad ?? []) as { id: string; template_key: string; last_error: string | null; attempts: number; created_at: string }[] };
}
