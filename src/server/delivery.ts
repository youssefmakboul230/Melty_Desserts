import "server-only";
import { cache } from "react";
import { createAnonClient } from "@/lib/supabase/anon";

export type ZoneView = { id: string; name: string; fee: number; freeFrom: number | null; minMinutes: number | null; maxMinutes: number | null };

/** Active delivery zones in the customer's language (public by RLS; inactive zones are invisible). */
export const getDeliveryZones = cache(async (locale: string): Promise<ZoneView[]> => {
  const { data, error } = await createAnonClient().from("delivery_zones").select("*").eq("is_active", true).order("display_order").order("name_en");
  if (error) throw new Error(`Failed to load delivery zones: ${error.message}`);
  return (data ?? []).map((z) => ({
    id: z.id, name: locale === "ar" ? z.name_ar : z.name_en, fee: Number(z.fee),
    freeFrom: z.free_delivery_threshold == null ? null : Number(z.free_delivery_threshold),
    minMinutes: z.est_minutes_min, maxMinutes: z.est_minutes_max,
  }));
});
