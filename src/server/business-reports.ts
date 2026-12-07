import "server-only";
import type { Range } from "@/lib/admin/range";
import { staffDb } from "@/server/admin-data";

type Money = { orders: number; total: number };
export type Breakdown = {
  payments: (Money & { method: string })[];
  statuses: (Money & { status: string })[];
  cancellations: (Money & { code: string | null; label_en: string | null; label_ar: string | null })[];
  refunded: Money;
  delivery: (Money & { zone: string; fees: number; free: number })[];
  monthly: (Money & { month: string })[];
  customers: { buyers: number; new: number; returning: number; repeat: number };
  codes: { code: string; orders: number; discount: number }[];
  loyalty: { earned: number; redeemed: number; adjusted: number; discount: number; outstanding: number };
};

export async function getBreakdown(r: Range): Promise<Breakdown> {
  const { data, error } = await (await staffDb()).rpc("report_breakdown", { p_from: r.from, p_to: r.to });
  if (error) throw new Error(error.message);
  return data as unknown as Breakdown;
}

export type StockRow = { sku: string; nameEn: string; nameAr: string; quantity: number; threshold: number; price: number; cost: number | null };

/** Stock on hand today. Costs appear only for people allowed to see them (RLS returns no rows to anyone else). */
export async function getStockReport(): Promise<StockRow[]> {
  const db = await staffDb();
  const [inv, costs] = await Promise.all([
    db.from("inventory").select("quantity, low_stock_threshold, variant_id, product_variants!inner(sku, price, is_active, products!inner(status, product_translations(locale, name)))").limit(2000),
    db.from("variant_costs").select("variant_id, cost").limit(2000),
  ]);
  if (inv.error) throw new Error(inv.error.message);
  const cost = new Map(((costs.data ?? []) as { variant_id: string; cost: number }[]).map((c) => [c.variant_id, Number(c.cost)]));
  type Row = { quantity: number; low_stock_threshold: number; variant_id: string; product_variants: { sku: string; price: number; is_active: boolean; products: { status: string; product_translations: { locale: string; name: string }[] } } };
  return ((inv.data ?? []) as unknown as Row[])
    .filter((x) => x.product_variants.is_active && x.product_variants.products.status !== "ARCHIVED")
    .map((x) => {
      const names = new Map(x.product_variants.products.product_translations.map((t) => [t.locale, t.name]));
      return { sku: x.product_variants.sku, nameEn: names.get("en") ?? x.product_variants.sku, nameAr: names.get("ar") ?? names.get("en") ?? x.product_variants.sku, quantity: x.quantity, threshold: x.low_stock_threshold, price: Number(x.product_variants.price), cost: cost.get(x.variant_id) ?? null };
    })
    .sort((a, b) => a.quantity - b.quantity);
}

export type CustomerRow = { name: string; phone: string; orders: number; spent: number; first: string; last: string };

/** Customers who bought in the period (sales only: confirmed or further, not refunded). */
export async function getCustomerReport(r: Range): Promise<CustomerRow[]> {
  const db = await staffDb();
  const { data, error } = await db.from("orders").select("customer_id, customer_name, phone, total, created_at")
    .in("status", ["CONFIRMED", "PREPARING", "READY_FOR_DELIVERY", "OUT_FOR_DELIVERY", "DELIVERED"]).neq("payment_status", "REFUNDED")
    .gte("created_at", `${r.from}T00:00:00+02:00`).lte("created_at", `${r.to}T23:59:59+02:00`).order("created_at", { ascending: true }).limit(5000);
  if (error) throw new Error(error.message);
  const by = new Map<string, CustomerRow>();
  for (const o of (data ?? []) as { customer_id: string; customer_name: string; phone: string; total: number; created_at: string }[]) {
    const c = by.get(o.customer_id) ?? { name: o.customer_name, phone: o.phone, orders: 0, spent: 0, first: o.created_at, last: o.created_at };
    c.orders += 1; c.spent += Number(o.total); c.last = o.created_at; c.name = o.customer_name;
    by.set(o.customer_id, c);
  }
  return [...by.values()].sort((a, b) => b.spent - a.spent);
}
