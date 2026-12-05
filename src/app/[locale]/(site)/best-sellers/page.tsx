import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeading } from "@/components/store/page-heading";
import { ProductListing, readParams } from "@/components/store/product-listing";
import { pageAlternates } from "@/lib/seo";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "Store.pages" });
  return { title: t("bestTitle"), description: t("bestLead"), alternates: pageAlternates(locale, "/best-sellers") };
}

export default async function Page({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Store.pages" });
  return (
    <div className="mx-auto max-w-7xl space-y-8 px-4 pb-10 sm:px-6 lg:px-8">
      <PageHeading title={t("bestTitle")} lead={t("bestLead")} />
      <ProductListing locale={locale} basePath="/best-sellers" scope="best" params={readParams(await searchParams)} />
    </div>
  );
}
