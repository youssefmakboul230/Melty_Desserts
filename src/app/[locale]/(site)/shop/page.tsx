import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeading } from "@/components/store/page-heading";
import { ProductListing, readParams } from "@/components/store/product-listing";
import { pageAlternates } from "@/lib/seo";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "Store.shop" });
  const b = await getTranslations({ locale, namespace: "Brand" });
  return { title: t("title"), description: b("tagline"), alternates: pageAlternates(locale, "/shop") };
}

export default async function ShopPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Store.shop" });
  return (
    <div className="mx-auto max-w-7xl space-y-8 px-4 pb-10 sm:px-6 lg:px-8">
      <PageHeading title={t("title")} />
      <ProductListing locale={locale} basePath="/shop" params={readParams(await searchParams)} />
    </div>
  );
}
