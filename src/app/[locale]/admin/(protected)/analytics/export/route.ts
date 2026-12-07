import { SEGMENTS, SORTS, sortStats, type Segment, type SortKey } from "@/lib/analytics";
import { csvCell } from "@/lib/admin/order-filters";
import { getCustomerStats } from "@/server/analytics";
import { AuthzError, requirePermission } from "@/server/auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try { await requirePermission("analytics.view"); await requirePermission("reports.export"); } catch (e) {
    if (e instanceof AuthzError) return new Response("Forbidden", { status: e.status });
    throw e;
  }
  const sp = new URL(req.url).searchParams;
  const segment = (SEGMENTS as readonly string[]).includes(sp.get("segment") ?? "") ? (sp.get("segment") as Segment) : null;
  const sort = (SORTS as readonly string[]).includes(sp.get("sort") ?? "") ? (sp.get("sort") as SortKey) : "spent";
  const all = await getCustomerStats();
  const rows = sortStats(segment ? all.filter((c) => c.segments.includes(segment)) : all, sort, sp.get("dir") === "asc" ? "asc" : "desc");
  const head = ["name", "phone", "orders", "spent", "average_order", "lifetime_value", "orders_per_month", "days_between_orders", "first_order", "last_order", "segments"];
  const body = [head.join(","), ...rows.map((c) => [c.name, c.phone, c.orders, c.spent.toFixed(2), c.average.toFixed(2), c.lifetimeValue.toFixed(2), c.perMonth?.toFixed(2) ?? "", c.daysBetween?.toFixed(1) ?? "", c.first, c.last, c.segments.join(" ")].map(csvCell).join(","))].join("\r\n");
  return new Response("\uFEFF" + body, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="customers${segment ? `-${segment}` : ""}-${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "private, no-store" },
  });
}
