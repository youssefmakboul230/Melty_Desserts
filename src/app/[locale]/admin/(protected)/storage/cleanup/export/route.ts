import { AuthzError, requirePermission } from "@/server/auth";
import { createAdminClient } from "@/server/supabase-admin";

export const dynamic = "force-dynamic";
const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

/** A copy of what the database cleanup is about to remove, taken before running it. */
export async function GET() {
  try { await requirePermission("database.cleanup"); } catch (e) {
    if (e instanceof AuthzError) return new Response("Forbidden", { status: e.status });
    throw e;
  }
  const db = createAdminClient();
  const [events, notifications, failures, carts] = await Promise.all([
    db.from("whatsapp_webhook_events").select("*").not("processed_at", "is", null).lt("received_at", ago(30)).limit(5000),
    db.from("notifications").select("*, orders(status)").in("status", ["SENT", "SKIPPED"]).lt("created_at", ago(90)).limit(5000),
    db.from("upload_failures").select("*").lt("created_at", ago(90)).limit(5000),
    db.from("carts").select("*, cart_items(*)").lt("updated_at", ago(60)).limit(5000),
  ]);
  const failed = [events, notifications, failures, carts].find((r) => r.error);
  if (failed) return new Response("Export failed", { status: 500 });
  const finished = (notifications.data ?? []).filter((n) => {
    const status = (n.orders as { status?: string } | null)?.status;
    return !status || status === "DELIVERED" || status === "CANCELLED";
  });
  const body = JSON.stringify({ exported_at: new Date().toISOString(), webhook_events: events.data, notifications: finished, upload_failures: failures.data, carts: carts.data }, null, 2);
  return new Response(body, {
    headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="cleanup-backup-${new Date().toISOString().slice(0, 10)}.json"`, "Cache-Control": "private, no-store" },
  });
}
