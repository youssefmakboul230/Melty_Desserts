import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { isRtl } from "@/i18n/routing";
import { BUNDLES_SLUG, getBundlesCategory } from "@/server/catalog";
import { CartButton } from "./cart-button";
import { LanguageSwitcher } from "./language-switcher";
import { HomeLink } from "./home-link";
import { Logo } from "./logo";
import { MobileMenu } from "./mobile-menu";

export async function Header({ locale }: { locale: string }) {
  const t = await getTranslations({ locale, namespace: "Store" });
  const bundles = await getBundlesCategory(locale).catch(() => undefined);   // the menu must never take a page down
  const links = [
    { href: "/shop", label: t("nav.shop") },
    ...(bundles ? [{ href: `/category/${BUNDLES_SLUG}`, label: t("nav.bundles") }] : []),
    { href: "/offers", label: t("nav.offers") },
    { href: "/best-sellers", label: t("nav.bestSellers") },
    { href: "/new", label: t("nav.newArrivals") },
    { href: "/about", label: t("nav.about") },
    { href: "/contact", label: t("nav.contact") },
    { href: "/track", label: t("nav.track") },
  ];
  return (
    <header className="print:hidden sticky top-0 z-40 border-b border-plum/10 bg-cream/85 backdrop-blur-md">
      {/* dir="ltr": the logo always sits at the far left, the actions at the far right, on both languages */}
      <div dir="ltr" className="flex h-[4.5rem] w-full items-center justify-between gap-4 px-4 sm:px-6 lg:px-10">
        <HomeLink label={t("nav.home")}><Logo /></HomeLink>
        <nav dir={isRtl(locale) ? "rtl" : "ltr"} aria-label={t("nav.menu")} className="hidden items-center gap-4 md:flex lg:gap-6 xl:gap-8">
          {links.map((l) => (
            <Link key={l.href} href={l.href} className="relative py-1 text-[0.8rem] lg:text-sm xl:text-[0.95rem] font-medium text-plum/80 transition hover:text-plum after:absolute after:inset-x-0 after:-bottom-0.5 after:h-0.5 after:origin-center after:scale-x-0 after:rounded-full after:bg-plum after:transition after:duration-300 hover:after:scale-x-100">{l.label}</Link>
          ))}
        </nav>
        <div className="flex items-center gap-1.5 sm:gap-2">
          <LanguageSwitcher className="hidden md:inline-flex" />
          <CartButton />
          <MobileMenu links={links} />
        </div>
      </div>
    </header>
  );
}
