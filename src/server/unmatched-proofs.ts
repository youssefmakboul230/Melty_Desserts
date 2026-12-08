import "server-only";
import { createAdminClient } from "@/server/supabase-admin";

export type UnmatchedPicture = { id: string; from: string; name: string | null; at: string; url: string };

/** WhatsApp pictures from the last two weeks that are not attached to any order. Check payments.verify first. */
export async function unmatchedPictures(): Promise<UnmatchedPicture[]> {
  const db = createAdminClient();
  const since = new Date(Date.now() - 14 * 86_400_000).toISOString();
  const { data } = await db.from("whatsapp_messages").select("id, created_at, storage_path, whatsapp_conversations(wa_id, display_name)")
    .eq("direction", "IN").eq("storage_bucket", "customer-uploads").not("storage_path", "is", null).gte("created_at", since).order("created_at", { ascending: false }).limit(20);
  const out: UnmatchedPicture[] = [];
  for (const m of data ?? []) {
    const c = (Array.isArray(m.whatsapp_conversations) ? m.whatsapp_conversations[0] : m.whatsapp_conversations) as { wa_id: string; display_name: string | null } | null;
    const url = (await db.storage.from("customer-uploads").createSignedUrl(m.storage_path as string, 300)).data?.signedUrl;
    if (url) out.push({ id: m.id, from: `+${c?.wa_id ?? ""}`, name: c?.display_name ?? null, at: m.created_at, url });
  }
  return out;
}
