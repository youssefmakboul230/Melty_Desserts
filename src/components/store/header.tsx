import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { CartButton } from "./cart-button";
import { LanguageSwitcher } from "./language-switcher";
import { MobileMenu } from "./mobile-menu";

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex flex-col leading-none ${className}`} dir="ltr">
      <span className="font-sans text-[1.7rem] font-extrabold lowercase tracking-tight">melty</span>
      <span className="mt-0.5 font-sans text-[0.5rem] font-medium uppercase tracking-[0.55em]">Desserts</span>
    </span>
  );
}

export async function Header({ locale }: { locale: string }) {
  const t = await getTranslations({ locale, namespace: "Store" });
  const links = [
    { href: "/", label: t("nav.home") },
    { href: "/shop", label: t("nav.shop") },
    { href: "/about", label: t("nav.about") },
    { href: "/contact", label: t("nav.contact") },
  ];
  return (
    <header className="sticky top-0 z-40 border-b border-plum/10 bg-blush/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <Link href="/" aria-label={t("nav.home")} className="shrink-0"><Wordmark /></Link>
        <nav aria-label={t("nav.menu")} className="hidden items-center gap-8 md:flex">
          {links.map((l) => (
            <Link key={l.href} href={l.href} className="relative text-sm font-medium after:absolute after:inset-x-0 after:-bottom-1 after:h-0.5 after:origin-center after:scale-x-0 after:bg-plum after:transition after:duration-300 hover:after:scale-x-100">{l.label}</Link>
          ))}
        </nav>
        <div className="flex items-center gap-1 sm:gap-2">
          <LanguageSwitcher className="hidden md:inline-block" />
          <CartButton />
          <MobileMenu links={links} />
        </div>
      </div>
    </header>
  );
}
