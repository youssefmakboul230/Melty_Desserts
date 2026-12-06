import "server-only";
import type { Range } from "@/lib/admin/range";
import { staffDb } from "@/server/admin-data";

export type Summary = { orders: number; itemsNet: number; delivery: number; totalSales: number; cogs: number | null; linesWithoutCost: number | null; expenses: number | null };
export type DailyPoint = { day: string; orders: number; itemsNet: number; delivery: number; total: number };
export type ProductRow = { productId: string; nameEn: string; nameAr: string; qty: number; orders: number; revenue: number; cost: number | null; linesWithoutCost: number | null; profit: number | null };
export const EXPENSE_CATEGORIES = ["ADS", "PACKAGING", "COURIER", "INGREDIENTS", "SALARIES", "RENT", "OTHER"] as const;
export type ExpenseRow = { id: string; spentOn: string; category: string; amount: number; note: string | null };

const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export async function getSummary(r: Range): Promise<Summary> {
  const { data, error } = await (await staffDb()).rpc("report_summary", { p_from: r.from, p_to: r.to });
  if (error) throw new Error(error.message);
  const x = (Array.isArray(data) ? data[0] : data) as Record<string, unknown>;
  return { orders: Number(x.orders), itemsNet: Number(x.items_net), delivery: Number(x.delivery), totalSales: Number(x.total_sales), cogs: n(x.cogs), linesWithoutCost: n(x.lines_without_cost), expenses: n(x.expenses) };
}
export async function getDaily(r: Range): Promise<DailyPoint[]> {
  const { data, error } = await (await staffDb()).rpc("report_sales_daily", { p_from: r.from, p_to: r.to });
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map((d) => ({ day: String(d.day), orders: Number(d.orders), itemsNet: Number(d.items_net), delivery: Number(d.delivery), total: Number(d.total) }));
}
export async function getProductReport(r: Range): Promise<ProductRow[]> {
  const { data, error } = await (await staffDb()).rpc("report_products", { p_from: r.from, p_to: r.to });
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map((p) => ({ productId: String(p.product_id), nameEn: String(p.name_en ?? ""), nameAr: String(p.name_ar ?? p.name_en ?? ""), qty: Number(p.qty), orders: Number(p.orders), revenue: Number(p.revenue), cost: n(p.cost), linesWithoutCost: n(p.lines_without_cost), profit: n(p.profit) }));
}
export async function listExpenses(r: Range): Promise<ExpenseRow[]> {
  const { data } = await (await staffDb()).from("expenses").select("id, spent_on, category, amount, note").gte("spent_on", r.from).lte("spent_on", r.to).order("spent_on", { ascending: false }).order("created_at", { ascending: false }).limit(1000);
  return ((data ?? []) as Record<string, unknown>[]).map((e) => ({ id: String(e.id), spentOn: String(e.spent_on), category: String(e.category), amount: Number(e.amount), note: (e.note as string | null) ?? null }));
}
export async function latestOrders(limit = 8) {
  const { data } = await (await staffDb()).from("orders").select("id, order_number, customer_name, status, payment_status, total, created_at").order("created_at", { ascending: false }).limit(limit);
  return (data ?? []) as { id: string; order_number: string; customer_name: string; status: string; payment_status: string; total: number; created_at: string }[];
}
/** "05 Dec" style label for chart axes, from a YYYY-MM-DD day (no time zone shifting). */
export const dayLabel = (iso: string, locale: string) => new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", { day: "2-digit", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
