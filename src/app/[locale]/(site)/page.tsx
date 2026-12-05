import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DripEdge, FallingDrop } from "@/components/store/drip";
import { ProductGrid } from "@/components/store/product-grid";
import { Reveal } from "@/components/store/reveal";
import { Section } from "@/components/store/section";
import { Link } from "@/i18n/navigation";
import { absoluteUrl, pageAlternates } from "@/lib/seo";
import { getActiveProducts, getCategories, withStock, type ProductView } from "@/server/catalog";
import { getContent, getPublicSettings, whatsappDigits } from "@/server/content";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "Brand" });
  return {
    title: { absolute: `${t("name")} | ${t("tagline")}` },
    description: t("tagline"),
    alternates: pageAlternates(locale),
    openGraph: { title: t("name"), description: t("tagline"), url: absoluteUrl(`/${locale}`), siteName: t("name"), locale: locale === "ar" ? "ar_EG" : "en_US", type: "website", images: [{ url: absoluteUrl("/brand/logo.jpg") }] },
  };
}

type Item = { title: string; body: string };

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Store" });
  const tb = await getTranslations({ locale, namespace: "Brand" });

  const [all, categories, content, { contact }] = await Promise.all([
    getActiveProducts(locale), getCategories(locale),
    getContent(locale, ["home.hero", "home.brand_intro", "home.why_choose_us", "home.offers_banner", "home.testimonials"]),
    getPublicSettings(),
  ]);

  const byOrder = (a: ProductView, b: ProductView) => a.displayOrder - b.displayOrder;
  const sections = {
    featured: all.filter((p) => p.isFeatured).sort(byOrder).slice(0, 4),
    best: all.filter((p) => p.isBestSeller).sort(byOrder).slice(0, 4),
    offers: all.filter((p) => p.onSale).sort((a, b) => b.maxDiscount - a.maxDiscount).slice(0, 4),
    fresh: [...all].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 4),
  };
  // One availability lookup covers every product shown on the page.
  const shown = new Map<string, ProductView>();
  for (const list of Object.values(sections)) for (const p of list) shown.set(p.id, p);
  const withAvail = new Map((await withStock([...shown.values()])).map((p) => [p.id, p]));
  const hydrate = (list: ProductView[]) => list.map((p) => withAvail.get(p.id) ?? p);

  const hero = (content["home.hero"] ?? {}) as { eyebrow?: string; title?: string; subtitle?: string; cta?: string };
  const intro = content["home.brand_intro"] as { title?: string; body?: string } | undefined;
  const why = content["home.why_choose_us"] as { title?: string; items?: Item[] } | undefined;
  const offersBanner = content["home.offers_banner"] as { title?: string; body?: string; cta?: string } | undefined;
  const testimonials = (content["home.testimonials"] as { items?: { name: string; text: string }[] } | undefined)?.items ?? [];
  const wa = whatsappDigits(contact.whatsapp_number);

  return (
    <>
      {/* HERO */}
      <section className="on-plum relative overflow-hidden bg-plum text-blush">
        <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 pb-24 pt-14 sm:px-6 md:grid-cols-2 md:pb-32 md:pt-20 lg:px-8">
          <div className="space-y-6">
            {hero.eyebrow && <p className="motion-safe:animate-rise text-sm font-medium uppercase tracking-[0.25em] text-blush/80">{hero.eyebrow}</p>}
            <h1 className="motion-safe:animate-rise font-display text-5xl font-semibold leading-[1.08] tracking-tight [animation-delay:80ms] sm:text-6xl lg:text-7xl">{hero.title ?? tb("tagline")}</h1>
            {hero.subtitle && <p className="motion-safe:animate-rise max-w-lg text-lg text-blush/85 [animation-delay:160ms]">{hero.subtitle}</p>}
            <div className="motion-safe:animate-rise flex flex-wrap gap-3 [animation-delay:240ms]">
              <Link href="/shop" className="rounded-full bg-blush px-8 py-3.5 font-semibold text-plum transition hover:scale-[1.03] hover:bg-white">{hero.cta ?? t("home.shopAll")}</Link>
              {wa && <a href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer" className="rounded-full border-2 border-blush/60 px-8 py-3.5 font-semibold transition hover:bg-blush hover:text-plum">{t("home.orderWhatsapp")}</a>}
            </div>
          </div>
          <div className="relative mx-auto w-full max-w-sm">
            <div className="relative overflow-hidden rounded-[2.5rem] bg-blush p-8 shadow-2xl shadow-black/30">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/logo.jpg" alt={tb("name")} width={1062} height={1280} fetchPriority="high" className="mx-auto h-auto w-full mix-blend-multiply" />
            </div>
            <FallingDrop className="pointer-events-none absolute -top-2 start-1/2 h-7 w-5 -translate-x-1/2 text-blush rtl:translate-x-1/2" />
          </div>
        </div>
        <DripEdge className="absolute inset-x-0 bottom-0 h-10 rotate-180 text-blush" />
      </section>

      {all.length === 0 && (
        <section className="mx-auto max-w-xl px-4 py-24 text-center">
          <h2 className="font-display text-3xl font-semibold">{t("home.emptyTitle")}</h2>
          <p className="mt-3 text-plum-300">{t("home.emptyBody")}</p>
        </section>
      )}

      {categories.length > 0 && (
        <Section title={t("home.categories")} id="categories">
          <ul className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
            {categories.slice(0, 8).map((c, i) => (
              <li key={c.id}>
                <Reveal delay={(i % 4) * 70}>
                  <Link href={`/category/${c.slug}`} className="group flex aspect-[4/3] flex-col justify-end overflow-hidden rounded-3xl bg-gradient-to-br from-blush-200 to-blush-50 p-5 shadow-sm transition duration-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-plum/10">
                    <span className="font-display text-xl font-semibold leading-snug">{c.name}</span>
                    <span className="mt-1 text-sm text-plum-500 transition group-hover:translate-x-1 rtl:group-hover:-translate-x-1">{t("home.shopAll")} <span aria-hidden="true" className="inline-block rtl:rotate-180">→</span></span>
                  </Link>
                </Reveal>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {sections.featured.length > 0 && <Section title={t("home.featured")} href="/shop" viewAll={t("common.viewAll")} id="featured"><ProductGrid products={hydrate(sections.featured)} locale={locale} priorityCount={4} /></Section>}

      {sections.offers.length > 0 && (
        <Section title={offersBanner?.title ?? t("home.offers")} href="/shop?sale=1" viewAll={t("common.viewAll")} id="offers">
          {offersBanner?.body && <p className="-mt-4 mb-8 max-w-2xl text-plum-500">{offersBanner.body}</p>}
          <ProductGrid products={hydrate(sections.offers)} locale={locale} />
        </Section>
      )}

      {sections.best.length > 0 && <Section title={t("home.bestSellers")} href="/shop" viewAll={t("common.viewAll")} id="best"><ProductGrid products={hydrate(sections.best)} locale={locale} /></Section>}

      {intro?.title && (
        <section className="on-plum my-12 bg-plum py-20 text-blush" aria-labelledby="intro-title">
          <Reveal className="mx-auto max-w-3xl space-y-5 px-4 text-center sm:px-6">
            <h2 id="intro-title" className="font-display text-3xl font-semibold sm:text-5xl">{intro.title}</h2>
            <p className="text-lg leading-relaxed text-blush/85">{intro.body}</p>
          </Reveal>
        </section>
      )}

      {why?.items && why.items.length > 0 && (
        <Section title={why.title ?? t("home.why")} id="why">
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {why.items.map((it, i) => (
              <li key={it.title}>
                <Reveal delay={i * 80} className="h-full">
                  <div className="h-full space-y-2 rounded-3xl bg-blush-50 p-6">
                    <span aria-hidden="true" className="flex h-10 w-10 items-center justify-center rounded-full bg-plum font-display text-lg text-blush">{i + 1}</span>
                    <h3 className="font-display text-lg font-semibold">{it.title}</h3>
                    <p className="text-sm text-plum-500">{it.body}</p>
                  </div>
                </Reveal>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {sections.fresh.length > 0 && <Section title={t("home.newArrivals")} href="/shop?sort=newest" viewAll={t("common.viewAll")} id="new"><ProductGrid products={hydrate(sections.fresh)} locale={locale} /></Section>}

      {testimonials.length > 0 && (
        <Section title={t("home.testimonials")} id="testimonials">
          <ul className="grid gap-4 md:grid-cols-3">
            {testimonials.slice(0, 3).map((q, i) => (
              <li key={i}><figure className="h-full space-y-3 rounded-3xl bg-blush-50 p-6"><blockquote className="text-plum-500">“{q.text}”</blockquote><figcaption className="text-sm font-semibold">{q.name}</figcaption></figure></li>
            ))}
          </ul>
        </Section>
      )}

      <section className="mx-auto max-w-7xl px-4 pb-4 pt-8 sm:px-6 lg:px-8">
        <Reveal className="flex flex-col items-center justify-between gap-5 rounded-[2rem] bg-blush-50 p-8 text-center sm:flex-row sm:text-start">
          <h2 className="font-display text-2xl font-semibold sm:text-3xl">{t("home.orderWhatsapp")}</h2>
          <div className="flex flex-wrap justify-center gap-3">
            {wa && <a href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer" className="rounded-full bg-plum px-7 py-3 font-semibold text-blush hover:bg-plum-700">WhatsApp</a>}
            <Link href="/contact" className="rounded-full border-2 border-plum px-7 py-3 font-semibold hover:bg-plum hover:text-blush">{t("nav.contact")}</Link>
          </div>
        </Reveal>
      </section>

      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({ "@context": "https://schema.org", "@type": "Organization", name: "Melty Desserts", url: absoluteUrl(`/${locale}`), logo: absoluteUrl("/brand/logo.jpg") }).replace(/</g, "\\u003c") }} />
    </>
  );
}
