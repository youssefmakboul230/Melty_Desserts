import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ProductListing, readParams } from "@/components/store/product-listing";
import { Link } from "@/i18n/navigation";
import { pageAlternates } from "@/lib/seo";
import { getCategories } from "@/server/catalog";

type Props = { params: Promise<{ locale: string; slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  const category = (await getCategories(locale)).find((c) => c.slug === slug);
  if (!category) return { title: (await getTranslations({ locale, namespace: "Store.notFound" }))("title"), robots: { index: false } };
  return { title: category.name, description: category.description ?? undefined, alternates: pageAlternates(locale, `/category/${slug}`) };
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const category = (await getCategories(locale)).find((c) => c.slug === slug);
  if (!category) notFound();
  const t = await getTranslations({ locale, namespace: "Store" });
  return (
    <div className="mx-auto max-w-7xl space-y-8 px-4 py-10 sm:px-6 lg:px-8">
      <nav aria-label="Breadcrumb" className="text-sm text-plum-500"><Link href="/shop" className="hover:underline">{t("nav.shop")}</Link> <span aria-hidden="true">/</span> <span aria-current="page">{category.name}</span></nav>
      <h1 className="font-display text-4xl font-semibold tracking-tight sm:text-5xl">{category.name}</h1>
      <ProductListing locale={locale} basePath={`/category/${slug}`} fixedCategorySlug={slug} params={readParams(await searchParams)} />
    </div>
  );
}
