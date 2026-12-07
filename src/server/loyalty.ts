import "server-only";
import { normalizePhone } from "@/lib/checkout/phone";
import { ORDER_NUMBER_RE, verifyOrderToken } from "@/lib/checkout/token";
import { rulesFrom } from "@/lib/loyalty";
import { createAdminClient } from "@/server/supabase-admin";

export type OrderRef = { number: string; token: string };

export async function loyaltyRules() {
  const { data } = await createAdminClient().from("business_settings").select("value").eq("key", "loyalty").maybeSingle();
  return rulesFrom(data?.value);
}

/**
 * Whose points may this browser use? Only a customer whose earlier order link it holds, and only when the phone typed now is
 * the phone of that order. A phone number on its own never unlocks points (anyone could type it).
 */
export async function verifiedLoyaltyCustomer(refs: OrderRef[], phone: string): Promise<{ customerId: string; ref: OrderRef } | null> {
  const secret = process.env.SUPABASE_SECRET_KEY;
  const wanted = normalizePhone(phone);
  if (!secret || !wanted) return null;
  for (const ref of refs.slice(0, 3)) {
    if (!ORDER_NUMBER_RE.test(ref.number) || !(await verifyOrderToken(ref.number, ref.token, secret))) continue;
    const { data } = await createAdminClient().from("orders").select("customer_id, phone").eq("order_number", ref.number).maybeSingle();
    if (data?.customer_id && data.phone === wanted) return { customerId: data.customer_id as string, ref };
  }
  return null;
}

export async function loyaltyBalance(customerId: string): Promise<number> {
  const { data } = await createAdminClient().from("loyalty_accounts").select("balance").eq("customer_id", customerId).maybeSingle();
  return Number(data?.balance ?? 0);
}
