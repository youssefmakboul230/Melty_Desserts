import "server-only";
import { cache } from "react";
import { createAnonClient } from "@/lib/supabase/anon";
import { createAdminClient } from "@/server/supabase-admin";

export type Governorate = "CAIRO" | "GIZA";
export type ZoneView = { id: string; governorate: Governorate | null; name: string; fee: number; freeFrom: number | null; minMinutes: number | null; maxMinutes: number | null };

/** Active delivery zones in the customer's language (public by RLS; inactive zones are invisible). */
export const getDeliveryZones = cache(async (locale: string): Promise<ZoneView[]> => {
  const { data, error } = await createAnonClient().from("delivery_zones").select("*").eq("is_active", true).order("display_order").order("name_en");
  if (error) throw new Error(`Failed to load delivery zones: ${error.message}`);
  return (data ?? []).map((z) => ({
    id: z.id, governorate: z.governorate === "CAIRO" || z.governorate === "GIZA" ? z.governorate : null, name: locale === "ar" ? z.name_ar : z.name_en, fee: Number(z.fee),
    freeFrom: z.free_delivery_threshold == null ? null : Number(z.free_delivery_threshold),
    minMinutes: z.est_minutes_min, maxMinutes: z.est_minutes_max,
  }));
});

export type DeliveryConfig = { mode: "ZONE" | "DISTANCE"; baseFee: number; perKm: number; minFee: number; maxKm: number | null; freeFrom: number | null };

/** What the checkout page needs to know about delivery pricing. The shop's coordinates are NOT included: distance is computed in the database. */
export const getDeliveryConfig = cache(async (): Promise<DeliveryConfig> => {
  const fallback: DeliveryConfig = { mode: "ZONE", baseFee: 0, perKm: 0, minFee: 0, maxKm: null, freeFrom: null };
  try {
    const { data } = await createAdminClient().from("business_settings").select("value").eq("key", "delivery_pricing").maybeSingle();
    const v = (data?.value ?? {}) as Record<string, unknown>;
    const num = (x: unknown) => (x === null || x === undefined || x === "" ? null : Number(x));
    if (v.mode !== "DISTANCE" || num(v.shop_lat) === null || num(v.shop_lng) === null) return fallback;
    return { mode: "DISTANCE", baseFee: num(v.base_fee) ?? 0, perKm: num(v.per_km) ?? 0, minFee: num(v.min_fee) ?? 0, maxKm: num(v.max_km), freeFrom: num(v.free_from) };
  } catch {
    return fallback;
  }
});
