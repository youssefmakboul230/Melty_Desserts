import { getTranslations, setRequestLocale } from "next-intl/server";
import { Tile, type IconName } from "@/components/admin/tiles";
import { staffDb } from "@/server/admin-data";
import { requireStaffPage } from "@/server/auth";

export const dynamic = "force-dynamic";

/** ERP System: everything about orders, one tile per stage of the order's journey, with live counts. */
export default async function ErpPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { permissions } = await requireStaffPage(locale);
  const t = await getTranslations("Admin");
  const db = await staffDb();
  const canOrders = permissions.includes("orders.view");
  const canPay = permissions.includes("payments.view") || permissions.includes("payments.verify");
  if (!canOrders && !canPay) await requireStaffPage(locale, "orders.view");
  const count = async (status: string) => (await db.from("orders").select("id", { count: "exact", head: true }).eq("status", status)).count ?? 0;
  const [verify, fresh, prep, ready, out] = canOrders
    ? await Promise.all(["AWAITING_PAYMENT_VERIFICATION", "CONFIRMED", "PREPARING", "READY_FOR_DELIVERY", "OUT_FOR_DELIVERY"].map(count))
    : [0, 0, 0, 0, 0];
  const stages: { show: boolean; href: string; icon: IconName; key: string; badge?: number }[] = [
    { show: canPay, href: "/admin/payments", icon: "pay", key: "payments", badge: verify },
    { show: canOrders, href: "/admin/queue/new", icon: "new", key: "new", badge: fresh },
    { show: canOrders, href: "/admin/queue/preparing", icon: "prep", key: "preparing", badge: prep },
    { show: canOrders, href: "/admin/queue/ready", icon: "ready", key: "ready", badge: ready },
    { show: canOrders, href: "/admin/queue/delivery", icon: "truck", key: "delivery", badge: out },
    { show: canOrders, href: "/admin/orders?status=DELIVERED", icon: "done", key: "delivered" },
    { show: canOrders, href: "/admin/orders?status=CANCELLED", icon: "cancel", key: "cancelled" },
    { show: canOrders, href: "/admin/orders", icon: "list", key: "all" },
    { show: canOrders, href: "/admin/receipts", icon: "list", key: "receipts" },
  ];
  return (
    <>
      <div>
        <h1 className="text-3xl font-bold">{t("erp.title")}</h1>
        <p className="text-plum-500">{t("erp.lead")}</p>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {stages.filter((s) => s.show).map((s) => <Tile key={s.key} href={s.href} icon={s.icon} title={t(`erp.stages.${s.key}.title`)} desc={t(`erp.stages.${s.key}.desc`)} badge={s.badge} />)}
      </div>
    </>
  );
}
