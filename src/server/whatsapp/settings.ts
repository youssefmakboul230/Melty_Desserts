import "server-only";
import type { Db } from "./shared";

/** The owner's two master switches (Admin > WhatsApp). No row yet means both are on. */
export type Automation = { replies: boolean; orderMessages: boolean };
export const AUTOMATION_KEY = "whatsapp_automation";

export async function readAutomation(db: Db): Promise<Automation> {
  const { data, error } = await db.from("business_settings").select("value").eq("key", AUTOMATION_KEY).maybeSingle();
  if (error) throw new Error(`could not read the WhatsApp switches: ${error.message}`);     // never guess: a switched-off shop must stay off
  const v = (data?.value ?? {}) as { replies?: unknown; order_messages?: unknown };
  return { replies: v.replies !== false, orderMessages: v.order_messages !== false };
}
export const OFF_REASON = "automatic order messages are switched off (Admin > WhatsApp)";
