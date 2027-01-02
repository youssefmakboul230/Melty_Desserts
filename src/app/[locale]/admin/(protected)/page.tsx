import { getTranslations, setRequestLocale } from "next-intl/server";
import { PushCard } from "@/components/admin/push-card";
import { Tile, type IconName } from "@/components/admin/tiles";
import { staffDb } from "@/server/admin-data";
import { getPermissions, getUser } from "@/server/auth";
import { vapidKeys } from "@/server/push/web-push";

/** The admin launcher: one big tile per area. Tiles only appear for people who hold the matching permission. */
export default async function AdminHome({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Admin");
  const [user, permissions] = await Promise.all([getUser(), getPermissions()]);
  const can = (...p: string[]) => p.some((x) => (permissions as string[]).includes(x));
  const db = await staffDb();
  const waiting = can("orders.view") ? (await db.from("orders").select("id", { count: "exact", head: true }).in("status", ["CONFIRMED", "AWAITING_PAYMENT_VERIFICATION"])).count ?? 0 : 0;
  const tiles: { show: boolean; href?: string; icon: IconName; key: string; badge?: number; soon?: boolean }[] = [
    { show: can("orders.view", "payments.view", "payments.verify"), href: "/admin/erp", icon: "erp", key: "erp", badge: waiting },
    { show: can("catalog.view"), href: "/admin/catalog", icon: "catalog", key: "catalog" },
    { show: can("inventory.view"), href: "/admin/inventory", icon: "inventory", key: "inventory" },
    { show: can("customers.view"), href: "/admin/customers", icon: "customers", key: "customers" },
    { show: can("delivery.manage", "settings.view"), href: "/admin/settings/delivery", icon: "delivery", key: "delivery" },
    { show: can("settings.view", "settings.manage"), href: "/admin/settings/discounts", icon: "discount", key: "discounts" },
    { show: can("whatsapp.view"), href: "/admin/whatsapp", icon: "whatsapp", key: "whatsapp" },
    { show: can("settings.manage_sensitive"), href: "/admin/settings/instapay", icon: "instapay", key: "instapay" },
    { show: can("finance.view", "reports.view"), href: "/admin/sales", icon: "sales", key: "sales" },
    { show: can("finance.view"), href: "/admin/profit", icon: "profit", key: "profit" },
    { show: can("finance.view"), href: "/admin/expenses", icon: "expenses", key: "expenses" },
    { show: can("reports.view"), href: "/admin/reports", icon: "reports", key: "reports" },
    { show: can("loyalty.view"), href: "/admin/loyalty", icon: "loyalty", key: "loyalty" },
    { show: can("analytics.view"), href: "/admin/analytics", icon: "analytics", key: "analytics" },
    { show: can("analytics.view"), href: "/admin/traffic", icon: "traffic", key: "traffic" },
    { show: can("storage.view"), href: "/admin/storage", icon: "storage", key: "storage" },
    { show: can("content.manage"), href: "/admin/content", icon: "content", key: "content" },
    { show: can("settings.view"), href: "/admin/settings/store", icon: "settings", key: "store" },
    { show: can("staff.manage"), href: "/admin/settings/staff", icon: "customers", key: "staff" },
    { show: can("audit.view"), href: "/admin/settings/audit", icon: "list", key: "audit" },
    { show: can("catalog.manage"), href: "/admin/offers", icon: "offers", key: "offers" },
    { show: can("catalog.manage"), href: "/admin/bundles", icon: "bundles", key: "bundles" },
  ];
  return (
    <>
      <div>
        <h1 className="text-3xl font-bold">{t("home.title")}</h1>
        <p className="text-plum-500">{t("signedInAs", { email: user?.email ?? "" })}</p>
      </div>
      {can("orders.view") && process.env.SUPABASE_SECRET_KEY && <PushCard publicKey={vapidKeys(process.env.SUPABASE_SECRET_KEY).publicKey} />}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {tiles.filter((x) => x.show).map((x) => (
          <Tile key={x.key} href={x.href} icon={x.icon} title={t(`tiles.${x.key}.title`)} desc={t(`tiles.${x.key}.desc`)} badge={x.badge} soon={x.soon} soonLabel={t("home.soon")} />
        ))}
      </div>
    </>
  );
}
