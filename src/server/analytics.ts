import "server-only";
import { segmentRulesFrom, toStat, type CustomerStat, type RawStat } from "@/lib/analytics";
import type { Range } from "@/lib/admin/range";
import { staffDb } from "@/server/admin-data";

const clock = () => Date.now();

export async function getSegmentRules() {
  const { data } = await (await staffDb()).from("business_settings").select("value").eq("key", "segments").maybeSingle();
  return segmentRulesFrom(data?.value);
}

export async function getCustomerStats(customerId?: string): Promise<CustomerStat[]> {
  const db = await staffDb();
  const [rules, res] = await Promise.all([getSegmentRules(), db.rpc("customer_stats", customerId ? { p_customer: customerId } : {})]);
  if (res.error) throw new Error(res.error.message);
  const now = clock();
  return ((res.data ?? []) as RawStat[]).map((r) => toStat(r, rules, now));
}

export type Timing = { orders: number; weekdays: { day: number; orders: number }[]; hours: { hour: number; orders: number }[]; months: { month: string; orders: number; total: number }[]; history_days: number };
export async function getPurchaseTiming(r: Range): Promise<Timing> {
  const { data, error } = await (await staffDb()).rpc("purchase_timing", { p_from: r.from, p_to: r.to });
  if (error) throw new Error(error.message);
  return data as unknown as Timing;
}
