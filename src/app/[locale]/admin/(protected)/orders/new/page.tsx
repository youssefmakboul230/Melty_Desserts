import { getTranslations, setRequestLocale } from "next-intl/server";
import { NewOrderForm } from "@/components/admin/new-order-form";
import { Link } from "@/i18n/navigation";
import { requireStaffPage } from "@/server/auth";
import { getDeliveryConfig, getDeliveryZones } from "@/server/delivery";
import { sellableVariants } from "@/server/staff-order-data";

export const dynamic = "force-dynamic";

export default async function NewOrderPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireStaffPage(locale, "orders.create");
  const t = await getTranslations({ locale, namespace: "Admin.newOrder" });
  const [variants, zones, config] = await Promise.all([sellableVariants(locale), getDeliveryZones(locale), getDeliveryConfig()]);
  return (
    <>
      <Link href="/admin/orders" className="text-sm underline underline-offset-4">← {(await getTranslations({ locale, namespace: "Admin.orders" }))("title")}</Link>
      <h1 className="text-3xl font-bold">{t("title")}</h1>
      <p className="text-sm text-plum-500">{t("lead")}</p>
      {variants.length === 0 ? <p className="rounded-2xl bg-white p-6">{t("noProducts")}</p> : <NewOrderForm variants={variants} zones={zones} config={config} />}
    </>
  );
}
