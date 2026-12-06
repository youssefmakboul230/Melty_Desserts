import "server-only";
import { cache } from "react";
import { createAnonClient } from "@/lib/supabase/anon";

export type PublicOffer = { scope: "ALL" | "CATEGORY" | "PRODUCT"; categoryId: string | null; productId: string | null; percent: number };

/** Offers that are running right now (the database only returns active, in-date rows to visitors). */
export const getActiveOffers = cache(async (): Promise<PublicOffer[]> => {
  const { data } = await createAnonClient().from("offers").select("scope, category_id, product_id, percent");
  return ((data ?? []) as { scope: PublicOffer["scope"]; category_id: string | null; product_id: string | null; percent: number | string }[])
    .map((o) => ({ scope: o.scope, categoryId: o.category_id, productId: o.product_id, percent: Number(o.percent) }));
});

/** The best offer percentage for one product (same rule as public.offer_percent in the database). */
export function offerPercentFor(offers: PublicOffer[], productId: string, categoryIds: string[]): number {
  let best = 0;
  for (const o of offers) {
    const hit = o.scope === "ALL" || (o.scope === "PRODUCT" && o.productId === productId) || (o.scope === "CATEGORY" && !!o.categoryId && categoryIds.includes(o.categoryId));
    if (hit && o.percent > best) best = o.percent;
  }
  return best;
}
