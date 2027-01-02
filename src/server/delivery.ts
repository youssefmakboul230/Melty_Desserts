import "server-only";
import { cache } from "react";
import { createAnonClient } from "@/lib/supabase/anon";
import { createAdminClient } from "@/server/supabase-admin";

export type Governorate = "CAIRO" | "GIZA";
export type ZoneView = { id: string; governorate: Governorate | null; name: string; fee: number; freeFrom: number | null };

/** Active delivery zones in the customer's language (public by RLS; inactive zones are invisible). */
export const getDeliveryZones = cache(async (locale: string): Promise<ZoneView[]> => {
  const { data, error } = await createAnonClient().from("delivery_zones").select("*").eq("is_active", true).order("display_order").order("name_en");
  if (error) throw new Error(`Failed to load delivery zones: ${error.message}`);
  return (data ?? []).map((z) => ({
    id: z.id, governorate: z.governorate === "CAIRO" || z.governorate === "GIZA" ? z.governorate : null, name: locale === "ar" ? z.name_ar : z.name_en, fee: Number(z.fee),
    freeFrom: z.free_delivery_threshold == null ? null : Number(z.free_delivery_threshold),
  }));
});

/**
 * The order amount that makes delivery free in EVERY area, for the shop pages shown before an area is chosen. Null = nothing to promise:
 * if one active area has no amount, or the lookup fails, the pages stay silent. With different amounts the highest is the one true everywhere.
 */
export const getFreeDeliveryFrom = cache(async (): Promise<number | null> => {
  try {
    const config = await getDeliveryConfig();
    if (config.mode === "DISTANCE") return config.freeFrom;
    const { data } = await createAnonClient().from("delivery_zones").select("free_delivery_threshold").eq("is_active", true)
      .order("free_delivery_threshold", { ascending: false, nullsFirst: true }).limit(1);
    const top = data?.[0]?.free_delivery_threshold;
    return top == null ? null : Number(top);
  } catch {
    return null;
  }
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
