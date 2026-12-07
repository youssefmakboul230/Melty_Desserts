import { csvCell } from "@/lib/admin/order-filters";
import { parseRange, type Range } from "@/lib/admin/range";
import type { Permission } from "@/lib/permissions";
import { getDaily, getProductReport } from "@/server/admin-reports";
import { AuthzError, requirePermission } from "@/server/auth";
import { getBreakdown, getCustomerReport, getStockReport } from "@/server/business-reports";

export const dynamic = "force-dynamic";

type Table = { head: string[]; rows: unknown[][] };
const REPORTS: Record<string, { also?: Permission; build: (r: Range) => Promise<Table> }> = {
  daily: { build: async (r) => ({ head: ["day", "orders", "items_net", "delivery_fees", "total"], rows: (await getDaily(r)).map((d) => [d.day, d.orders, d.itemsNet, d.delivery, d.total]) }) },
  products: { build: async (r) => ({ head: ["product_en", "product_ar", "units", "orders", "revenue"], rows: (await getProductReport(r)).map((p) => [p.nameEn, p.nameAr, p.qty, p.orders, p.revenue]) }) },
  payments: { build: async (r) => ({ head: ["payment_method", "orders", "total"], rows: (await getBreakdown(r)).payments.map((p) => [p.method, p.orders, p.total]) }) },
  delivery: { build: async (r) => ({ head: ["zone", "orders", "delivery_fees", "free_deliveries", "total"], rows: (await getBreakdown(r)).delivery.map((z) => [z.zone, z.orders, z.fees, z.free, z.total]) }) },
  monthly: { build: async (r) => ({ head: ["month", "orders", "total"], rows: (await getBreakdown(r)).monthly.map((m) => [m.month, m.orders, m.total]) }) },
  customers: { also: "customers.view", build: async (r) => ({ head: ["name", "phone", "orders", "spent", "first_order", "last_order"], rows: (await getCustomerReport(r)).map((c) => [c.name, c.phone, c.orders, c.spent.toFixed(2), c.first, c.last]) }) },
  inventory: { also: "inventory.view", build: async () => ({ head: ["sku", "product_en", "product_ar", "quantity", "low_stock_level", "price"], rows: (await getStockReport()).map((s) => [s.sku, s.nameEn, s.nameAr, s.quantity, s.threshold, s.price]) }) },
};

/** CSV downloads (UTF-8 with BOM so Excel shows Arabic). Permissions are checked here: layouts do not cover route handlers. */
export async function GET(req: Request) {
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const report = Object.hasOwn(REPORTS, sp.type ?? "") ? REPORTS[sp.type] : null;
  try {
    await requirePermission("reports.export");
    if (report?.also) await requirePermission(report.also);
  } catch (e) {
    if (e instanceof AuthzError) return new Response("Forbidden", { status: e.status });
    throw e;
  }
  if (!report) return new Response("Unknown report", { status: 400 });
  const range = parseRange(sp);
  const { head, rows } = await report.build(range);
  const body = [head.join(","), ...rows.map((row) => row.map(csvCell).join(","))].join("\r\n");
  return new Response("\uFEFF" + body, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${sp.type}-${range.from}-${range.to}.csv"`, "Cache-Control": "private, no-store" },
  });
}
