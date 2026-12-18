import "server-only";
import { createAdminClient } from "@/server/supabase-admin";
import { cairoInstant, type Range } from "@/lib/admin/range";

export type Traffic = {
  totals: { visitors: number; sessions: number; pageviews: number; bounces: number; new_visitors: number; returning_visitors: number; orders: number; revenue: number };
  daily: { day: string; visitors: number; sessions: number; pageviews: number; orders: number }[];
  sources: { source: string; medium: string; sessions: number; visitors: number; carts: number; checkouts: number; orders: number; revenue: number }[];
  first_touch: { source: string; medium: string; visitors: number }[];
  campaigns: { campaign: string; sessions: number; orders: number }[];
  referrers: { host: string; sessions: number }[];
  pages: { path: string; views: number; visitors: number }[];
  products: { product: string; views: number; carts: number; removed: number }[];
  searches: { term: string; n: number }[];
  funnel: { sessions: number; product_view: number; add_to_cart: number; begin_checkout: number; order_placed: number };
  devices: { device: string; sessions: number }[];
  countries: { country: string; sessions: number }[];
  languages: { lang: string; sessions: number }[];
  visit_counts: { once: number; twice: number; three_plus: number };
};
export type Live = { active: number; pages: { path: string; n: number }[]; recent: { at: string; event: string; path: string | null; product: string | null; country: string | null; device: string | null }[] };

const call = (fn: string, args: Record<string, unknown>) => (createAdminClient().rpc as unknown as (f: string, a: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>)(fn, args);

/** Returns null when the analytics tables are not installed yet (the page then shows a setup note instead of failing). */
export async function getTraffic(r: Range): Promise<Traffic | null> {
  const { data, error } = await call("site_analytics", { p_from: cairoInstant(r.from), p_to: cairoInstant(r.to, 1) });
  if (error) { console.error("site_analytics failed", error.message); return null; }
  return data as Traffic;
}
export async function getLive(): Promise<Live | null> {
  const { data, error } = await call("site_live_now", {});
  return error ? null : (data as Live);
}
