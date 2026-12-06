import { getTranslations, setRequestLocale } from "next-intl/server";
import { Tile, type IconName } from "@/components/admin/tiles";
import { staffDb } from "@/server/admin-data";
import { getPermissions, getUser } from "@/server/auth";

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
    { show: can("settings.manage_sensitive"), href: "/admin/settings/instapay", icon: "instapay", key: "instapay" },
    { show: can("finance.view", "reports.view"), icon: "sales", key: "sales", soon: true },
    { show: can("finance.view"), icon: "profit", key: "profit", soon: true },
    { show: can("finance.view"), icon: "expenses", key: "expenses", soon: true },
    { show: can("catalog.manage"), icon: "offers", key: "offers", soon: true },
    { show: can("catalog.manage"), icon: "bundles", key: "bundles", soon: true },
  ];
  return (
    <>
      <div>
        <h1 className="text-3xl font-bold">{t("home.title")}</h1>
        <p className="text-plum-500">{t("signedInAs", { email: user?.email ?? "" })}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {tiles.filter((x) => x.show).map((x) => (
          <Tile key={x.key} href={x.href} icon={x.icon} title={t(`tiles.${x.key}.title`)} desc={t(`tiles.${x.key}.desc`)} badge={x.badge} soon={x.soon} soonLabel={t("home.soon")} />
        ))}
      </div>
    </>
  );
}
