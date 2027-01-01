import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { HeroArt } from "@/components/store/hero-art";
import { HeroSlider, type Slide } from "@/components/store/hero-slider";
import { ProductGrid } from "@/components/store/product-grid";
import { Section } from "@/components/store/section";
import { Link } from "@/i18n/navigation";
import { absoluteUrl, brandLd, jsonLdString, pageAlternates } from "@/lib/seo";
import { formatMoney } from "@/lib/store/money";
import { intervalMs, pickSlides, type HeroSliderConfig } from "@/lib/store/hero-slides";
import { BUNDLES_SLUG, getActiveProducts, getCategories, withStock } from "@/server/catalog";
import { getContent } from "@/server/content";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "Brand" });
  return {
    title: { absolute: t("seoTitle") },
    description: t("seoDescription"),
    alternates: pageAlternates(locale),
    openGraph: { title: t("seoTitle"), description: t("seoDescription"), url: absoluteUrl(`/${locale}`), siteName: t("name"), locale: locale === "ar" ? "ar_EG" : "en_US", type: "website", images: [{ url: absoluteUrl("/brand/og-2.png"), width: 2400, height: 1260, alt: t("name") }] },
    twitter: { card: "summary_large_image", title: t("seoTitle"), description: t("seoDescription"), images: [absoluteUrl("/brand/og-2.png")] },
  };
}

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Store" });
  const tb = await getTranslations({ locale, namespace: "Brand" });

  const [all, content, categories] = await Promise.all([getActiveProducts(locale), getContent(locale, ["home.hero", "home.hero_slider", "home.offers_banner"]), getCategories(locale)]);
  const bundlesId = categories.find((c) => c.slug === BUNDLES_SLUG)?.id;
  const isBundle = (p: { categoryIds: string[] }) => !!bundlesId && p.categoryIds.includes(bundlesId);
  const bundles = await withStock(all.filter(isBundle).slice(0, 4));
  const offers = await withStock(all.filter((p) => p.onSale && !isBundle(p)).sort((a, b) => b.maxDiscount - a.maxDiscount).slice(0, 4));
  const best = await withStock(all.filter((p) => p.isBestSeller).slice(0, 4));
  const fresh = await withStock(all.filter((p) => p.isNew).slice(0, 4));
  const hero = (content["home.hero"] ?? {}) as { eyebrow?: string; title?: string; subtitle?: string; cta?: string };
  const slides: Slide[] = pickSlides(all, content["home.hero_slider"] as HeroSliderConfig | undefined).map((p) => ({
    id: p.id, slug: p.slug, name: p.name, image: p.images[0]?.url ?? null, alt: p.images[0]?.alt ?? p.name,
    price: !p.priced ? t("common.priceSoon") : `${p.variants.length > 1 && p.fromPrice !== p.variants[0]?.unit ? `${t("common.from")} ` : ""}${formatMoney(p.fromPrice, locale)}`,
    badge: p.onSale ? t("common.off", { percent: p.maxDiscount }) : p.isBestSeller ? t("common.bestSeller") : p.isNew ? t("common.new") : null,
  }));
  const banner = content["home.offers_banner"] as { title?: string; body?: string; cta?: string; href?: string } | undefined;
  const bannerHref = ["/offers", "/shop", "/best-sellers", "/new"].includes(banner?.href ?? "") ? banner!.href! : "/offers";

  return (
    <>
      <section className="relative overflow-hidden">
        <div aria-hidden="true" className="pointer-events-none absolute -top-40 end-[-12rem] h-[34rem] w-[34rem] rounded-full bg-blush/60 blur-3xl" />
        <div className="relative mx-auto grid max-w-7xl items-center gap-10 px-4 pb-14 pt-10 sm:px-6 md:grid-cols-[1.05fr_0.95fr] md:pb-20 md:pt-14 lg:px-8">
          <div className="space-y-7">
            <h1 className="motion-safe:animate-rise font-display text-[2.6rem] font-bold leading-[1.12] tracking-tight [animation-delay:80ms] sm:text-6xl lg:text-[4.25rem]">{hero.title ?? tb("tagline")}</h1>
            {hero.subtitle && <p className="motion-safe:animate-rise max-w-xl text-lg leading-relaxed text-plum-500 [animation-delay:160ms]">{hero.subtitle}</p>}
            <div className="motion-safe:animate-rise flex flex-wrap gap-3 [animation-delay:240ms]">
              <Link href="/shop" className="inline-flex items-center gap-2 rounded-full bg-plum px-8 py-4 font-semibold text-blush shadow-lg shadow-plum/25 transition hover:-translate-y-0.5 hover:bg-plum-700">{hero.cta ?? t("home.shopAll")} <span aria-hidden="true" className="rtl:rotate-180">→</span></Link>
            </div>
          </div>
          {slides.length > 0 ? <HeroSlider slides={slides} intervalMs={intervalMs(content["home.hero_slider"] as HeroSliderConfig | undefined)} /> : <HeroArt className="mx-auto w-full max-w-sm md:max-w-none" />}
        </div>
      </section>

      <section aria-label={tb("name")} className="border-y border-plum/10 bg-white/60">
        <ul className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-8 gap-y-2 px-4 py-5 font-display text-lg font-semibold text-plum/80 sm:px-6 lg:px-8">
          {categories.map((c, i) => <li key={c.id} className="flex items-center gap-8">{i > 0 && <span aria-hidden="true" className="text-gold">✦</span>}<Link href={`/category/${c.slug}`} className="underline-offset-4 hover:text-plum hover:underline">{c.name}</Link></li>)}
        </ul>
      </section>

      {banner?.title && (
        <section aria-label={banner.title} className="mx-auto mt-10 max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="on-plum flex flex-wrap items-center justify-between gap-4 rounded-[2rem] bg-gradient-to-br from-plum to-plum-700 px-8 py-7 text-blush">
            <div className="space-y-1"><h2 className="font-display text-2xl font-bold sm:text-3xl">{banner.title}</h2>{banner.body && <p className="text-blush/85">{banner.body}</p>}</div>
            {banner.cta && <Link href={bannerHref} className="rounded-full bg-blush px-6 py-3 font-semibold text-plum transition hover:-translate-y-0.5">{banner.cta}</Link>}
          </div>
        </section>
      )}

      {all.length === 0 && (
        <section className="mx-auto max-w-xl px-4 py-24 text-center">
          <h2 className="font-display text-3xl font-semibold">{t("home.emptyTitle")}</h2>
          <p className="mt-3 text-plum-300">{t("home.emptyBody")}</p>
        </section>
      )}

      {bundles.length > 0 && (
        <Section title={t("home.bundles")} href={`/category/${BUNDLES_SLUG}`} viewAll={t("common.viewAll")} id="bundles">
          <ProductGrid products={bundles} locale={locale} priorityCount={4} />
        </Section>
      )}

      {offers.length > 0 && (
        <Section title={t("home.offers")} href="/offers" viewAll={t("common.viewAll")} id="offers">
          <ProductGrid products={offers} locale={locale} priorityCount={4} />
        </Section>
      )}

      {best.length > 0 && (
        <Section title={t("nav.bestSellers")} href="/best-sellers" viewAll={t("common.viewAll")} id="best-sellers">
          <ProductGrid products={best} locale={locale} />
        </Section>
      )}

      {fresh.length > 0 && (
        <Section title={t("nav.newArrivals")} href="/new" viewAll={t("common.viewAll")} id="new">
          <ProductGrid products={fresh} locale={locale} />
        </Section>
      )}

      {brandLd(locale, tb("name"), tb("seoDescription")).map((d, i) => <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(d) }} />)}
    </>
  );
}
