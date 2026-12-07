"use server";
import { z } from "zod";
import { loyaltyRules, verifiedLoyaltyCustomer, type OrderRef } from "@/server/loyalty";
import { createAdminClient } from "@/server/supabase-admin";

export type LoyaltyOffer = { balance: number; points: number; discount: number; ref: OrderRef };

const input = z.object({
  refs: z.array(z.object({ number: z.string().max(20), token: z.string().max(128) })).min(1).max(3),
  phone: z.string().max(30),
  base: z.number().min(0).max(10_000_000),
});

/** Checkout preview: what the visitor may redeem. The order itself is checked again by the database. */
export async function loyaltyOfferAction(raw: unknown): Promise<LoyaltyOffer | null> {
  const p = input.safeParse(raw);
  if (!p.success) return null;
  try {
    if (!(await loyaltyRules()).enabled) return null;
    const who = await verifiedLoyaltyCustomer(p.data.refs, p.data.phone);
    if (!who) return null;
    const { data } = await createAdminClient().rpc("loyalty_quote", { p_customer: who.customerId, p_base: p.data.base });
    const q = data as { balance: number; points: number; discount: number } | null;
    return q && q.balance > 0 ? { balance: q.balance, points: q.points, discount: Number(q.discount), ref: who.ref } : null;
  } catch {
    return null;
  }
}
