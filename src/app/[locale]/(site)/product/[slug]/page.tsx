import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AddToCart } from "@/components/store/add-to-cart";
import { ProductGallery } from "@/components/store/product-gallery";
import { ProductGrid } from "@/components/store/product-grid";
import { Section } from "@/components/store/section";
import { TrackEvent } from "@/components/tracking/track-event";
import { Link } from "@/i18n/navigation";
import { absoluteUrl, breadcrumbLd, jsonLdString, pageAlternates } from "@/lib/seo";
import { parseMixChoice } from "@/lib/store/mix-choice";
import { formatMoney } from "@/lib/store/money";
import { getFreeDeliveryFrom } from "@/server/delivery";
import { getActiveProducts, getCategories, getProductBySlug, withStock } from "@/server/catalog";

type Props = { params: Promise<{ locale: string; slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  const p = await getProductBySlug(slug, locale);
  if (!p) return { title: (await getTranslations({ locale, namespace: "Store.product" }))("notFoundTitle"), robots: { index: false } };
  const desc = (p.description?.trim() || (await getTranslations({ locale, namespace: "Store.product" }))("seoFallback", { name: p.name })).slice(0, 160);
  return {
    title: p.name, description: desc, alternates: pageAlternates(locale, `/product/${slug}`),
    openGraph: { title: p.name, description: desc, url: absoluteUrl(`/${locale}/product/${slug}`), type: "website", siteName: "Melty Desserts", locale: locale === "ar" ? "ar_EG" : "en_US", images: [p.images[0] ? { url: absoluteUrl(p.images[0].url) } : { url: absoluteUrl("/brand/og-2.png"), width: 2400, height: 1260 }] },
    twitter: { card: "summary_large_image", title: p.name, description: desc },
  };
}

export default async function ProductPage({ params }: Props) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const p = await getProductBySlug(slug, locale);
  if (!p && slug === "mix-box") redirect(`/${locale}/category/gift-boxes`);   // replaced by one mix box per shape; old links land where those are
  if (!p) notFound();
  const t = await getTranslations({ locale, namespace: "Store" });
  const [all, categories, freeFrom] = await Promise.all([getActiveProducts(locale, true), getCategories(locale), getFreeDeliveryFrom()]);
  const related = await withStock(all.filter((o) => o.id !== p.id && o.categoryIds.some((c) => p.categoryIds.includes(c))).slice(0, 4));
  const category = categories.find((c) => p.categoryIds.includes(c.id));

  const available = p.variants.filter((v) => v.stock?.inStock);
  const priced = p.variants.filter((v) => v.priced);
  const url = absoluteUrl(`/${locale}/product/${slug}`);
  const jsonLd = {
    "@context": "https://schema.org", "@type": "Product", name: p.name, description: p.description ?? undefined, url,
    image: p.images.map((i) => absoluteUrl(i.url)), sku: p.variants[0]?.sku, brand: { "@type": "Brand", name: "Melty Desserts" },
    offers: priced.length === 0 ? undefined : priced.map((v) => ({
      "@type": "Offer", sku: v.sku, price: v.unit.toFixed(2), priceCurrency: "EGP", url: absoluteUrl(`/${locale}/product/${slug}`),
      availability: v.stock?.inStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
    })),
  };
  const details = [
    { title: t("product.description"), body: p.description }, { title: t("product.ingredients"), body: p.ingredients },
    { title: t("product.allergens"), body: p.allergens }, { title: t("product.storage"), body: p.storageInstructions },
  ].filter((d) => d.body);

  const box = p.mixShapeIds.length ? {
    size: p.pieces,
    choices: (await withStock(all.filter((o) => !o.mixShapeIds.length && o.shapeId && p.mixShapeIds.includes(o.shapeId))))
      .filter((o) => !o.soldOut).sort((a, b) => a.displayOrder - b.displayOrder).map((o) => (o.isComponent ? { id: o.id, name: o.name, order: o.displayOrder, mix: parseMixChoice(o.slug) ?? undefined } : { id: o.id, name: o.name, order: o.displayOrder, image: o.images[0]?.url ?? null })),
  } : undefined;
  // A single-kind pack points to the mix box that can hold it.
  const mix = !box && p.shapeId ? all.find((o) => o.mixShapeIds.includes(p.shapeId!)) : undefined;

  // Show weights only when the variant label doesn't already say them (avoids "250 g: 250 g").
  const latin = (x: string) => x.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660));
  const weightNotes = p.variants
    .filter((v) => !p.pieces && v.weightGrams && !latin(v.label ?? "").includes(String(v.weightGrams)))
    .map((v) => (v.label ? `${v.label}: ` : "") + t("product.weight", { grams: v.weightGrams! }));

  return (
    <>
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <nav aria-label="Breadcrumb" className="mb-6 text-sm text-plum-500">
          <Link href="/shop" className="hover:underline">{t("nav.shop")}</Link>
          {category && <> <span aria-hidden="true">/</span> <Link href={`/category/${category.slug}`} className="hover:underline">{category.name}</Link></>}
          {" "}<span aria-hidden="true">/</span> <span aria-current="page">{p.name}</span>
        </nav>
        <div className="grid gap-10 lg:grid-cols-2 lg:gap-16">
          <ProductGallery images={p.images} name={p.name} placeholderLabel={t("common.noImage")} labelThumb={t("product.details")} />
          <div className="space-y-6 lg:sticky lg:top-24 lg:self-start">
            <div className="flex flex-wrap gap-2">
              {p.isBestSeller && <span className="rounded-full bg-plum px-3 py-1 text-xs font-semibold text-blush">{t("common.bestSeller")}</span>}
              {p.isFeatured && <span className="rounded-full border border-plum px-3 py-1 text-xs font-semibold">{t("common.featured")}</span>}
              {p.isNew && <span className="rounded-full bg-gold px-3 py-1 text-xs font-semibold text-white">{t("common.new")}</span>}
              {p.priced && p.soldOut && <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold">{t("common.soldOut")}</span>}
            </div>
            <h1 className="font-display text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">{p.name}</h1>
            {p.priced && available.length === 0 && <p className="text-plum-500">{t("common.soldOut")}</p>}
            {p.facts.length > 0 && (
              <dl className="flex flex-wrap gap-2 text-sm">
                {p.facts.map((f) => <div key={f.kind} className="rounded-2xl bg-blush-50 px-4 py-2"><dt className="text-xs text-plum-500">{t(`product.facts.${f.kind}`)}</dt><dd className="font-semibold">{f.value}</dd></div>)}
              </dl>
            )}
            {p.pieces && <p className="rounded-2xl bg-plum px-4 py-3 text-base font-semibold text-blush">{p.packGrams ? t("common.packWeight", { n: p.pieces, grams: p.packGrams }) : t("common.pack", { n: p.pieces })}</p>}
            <AddToCart variants={p.variants} name={p.name} box={box} note={mix && (
              <Link href={`/product/${mix.slug}`} className="block rounded-2xl border-2 border-dashed border-plum/40 px-4 py-3 text-sm font-semibold transition hover:bg-blush-50">{t("product.mixHint")} <span aria-hidden="true" className="inline-block rtl:rotate-180">→</span></Link>
            )} />
            {freeFrom !== null && <p className="rounded-2xl bg-blush-50 px-4 py-3 text-sm font-semibold">🚚 {t("freeDelivery.strip", { amount: formatMoney(freeFrom, locale) })}</p>}
            {weightNotes.length > 0 && <p className="text-sm text-plum-500">{weightNotes.join(" · ")}</p>}
            {details.length > 0 && (
              <div className="divide-y divide-plum/15 rounded-3xl bg-blush-50 px-5">
                {details.map((d) => (
                  <section key={d.title} className="py-4"><h2 className="mb-1 font-display text-base font-semibold">{d.title}</h2><p className="whitespace-pre-line text-sm leading-relaxed text-plum-500">{d.body}</p></section>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
      {priced.length > 0 && <TrackEvent name="ViewContent" once={p.id} params={{ content_ids: priced.map((v) => v.id), content_name: p.name, content_type: "product", value: Math.min(...priced.map((v) => v.unit)), currency: "EGP" }} />}
      {related.length > 0 && <Section title={t("product.related")} id="related"><ProductGrid products={related} locale={locale} /></Section>}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(jsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(breadcrumbLd([{ name: t("nav.home"), path: `/${locale}` }, { name: t("nav.shop"), path: `/${locale}/shop` }, ...(category ? [{ name: category.name, path: `/${locale}/category/${category.slug}` }] : []), { name: p.name, path: `/${locale}/product/${slug}` }])) }} />
    </>
  );
}
