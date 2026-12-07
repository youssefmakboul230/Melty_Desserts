import { csvCell, parseFilters } from "@/lib/admin/order-filters";
import { AuthzError, requirePermission } from "@/server/auth";
import { exportOrders } from "@/server/admin-data";

export const dynamic = "force-dynamic";

/** CSV download. Route handlers aren't covered by the page layout, so permission is checked here. */
export async function GET(req: Request) {
  try { await requirePermission("orders.export"); } catch (e) {
    if (e instanceof AuthzError) return new Response("Forbidden", { status: e.status });
    throw e;
  }
  const f = parseFilters(Object.fromEntries(new URL(req.url).searchParams));
  const rows = await exportOrders(f);
  const head = ["order_number", "created_at", "customer_name", "phone", "status", "payment_method", "payment_status", "source", "zone", "address", "subtotal", "delivery_fee", "discount", "loyalty_discount", "total"];
  const lines = [head.join(",")];
  for (const r of rows as Record<string, unknown>[]) {
    lines.push([r.order_number, r.created_at, r.customer_name, r.phone, r.status, r.payment_method, r.payment_status, r.source, r.delivery_zone_name, r.address_line, r.subtotal, r.delivery_fee, r.discount, r.loyalty_discount, r.total].map(csvCell).join(","));
  }
  return new Response("\uFEFF" + lines.join("\r\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="orders-${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "private, no-store" },
  });
}
