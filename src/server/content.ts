import "server-only";
import { cache } from "react";
import { createAnonClient } from "@/lib/supabase/anon";

/** Editable website content (website_content table). Only active rows are visible to the public (RLS). */
export const getContent = cache(async (locale: string, keys: string[]) => {
  const { data, error } = await createAnonClient().from("website_content").select("key, content").in("key", keys).eq("is_active", true);
  if (error) throw new Error(`Failed to load content: ${error.message}`);
  const out: Record<string, Record<string, unknown> | undefined> = {};
  for (const row of data ?? []) {
    const c = row.content as Record<string, unknown>;
    out[row.key] = (c[locale] ?? c.en ?? c) as Record<string, unknown>;
  }
  return out;
});

export type ContactSettings = {
  whatsapp_number: string; phone: string; email: string; instagram: string; facebook: string; address_en: string; address_ar: string;
};

/** Public business settings (is_public = true only; InstaPay and other sensitive keys are invisible to anon by RLS). */
export const getPublicSettings = cache(async () => {
  const { data, error } = await createAnonClient().from("business_settings").select("key, value");
  if (error) throw new Error(`Failed to load settings: ${error.message}`);
  const m = new Map((data ?? []).map((r) => [r.key, r.value as Record<string, unknown>]));
  const contact = { whatsapp_number: "", phone: "", email: "", instagram: "", facebook: "", address_en: "", address_ar: "", ...(m.get("contact") as object) } as ContactSettings;
  const availability = { open: true, message_en: "", message_ar: "", ...(m.get("store_availability") as object) };
  return { contact, availability };
});

/** Digits-only wa.me number, or null when not configured/invalid. */
export function whatsappDigits(raw: string): string | null {
  const d = raw.replace(/\D/g, "");
  return d.length >= 8 && d.length <= 15 ? d : null;
}
