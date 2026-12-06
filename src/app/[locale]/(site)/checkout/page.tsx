import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CheckoutForm } from "@/components/store/checkout-form";
import { PageHeading } from "@/components/store/page-heading";
import { getDeliveryConfig, getDeliveryZones } from "@/server/delivery";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "Store.checkout" });
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function CheckoutPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Store.checkout" });
  const [zones, config] = await Promise.all([getDeliveryZones(locale), getDeliveryConfig()]);
  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 pb-16 sm:px-6 lg:px-8">
      <PageHeading title={t("title")} />
      <CheckoutForm zones={zones} config={config} />
    </div>
  );
}
