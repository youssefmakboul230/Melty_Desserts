import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { ContactSettings } from "@/server/content";
import { whatsappDigits } from "@/server/content";
import { Logo } from "./logo";

export async function Footer({ locale, contact, about }: { locale: string; contact: ContactSettings; about?: string }) {
  const t = await getTranslations({ locale, namespace: "Store" });
  const wa = whatsappDigits(contact.whatsapp_number);
  const address = locale === "ar" ? contact.address_ar || contact.address_en : contact.address_en || contact.address_ar;
  const socials = [
    contact.instagram && { label: "Instagram", href: contact.instagram },
    contact.facebook && { label: "Facebook", href: contact.facebook },
  ].filter(Boolean) as { label: string; href: string }[];
  const safeHref = (h: string) => (/^https?:\/\//i.test(h) ? h : null);
  return (
    <footer className="on-plum mt-24 rounded-t-[2.5rem] bg-plum text-blush">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-3 lg:px-8">
        <div className="space-y-4">
          <Logo className="text-blush" markClass="h-12" />
          <p className="max-w-xs text-sm text-blush/80">{about ?? t("footer.payments")}</p>
        </div>
        <nav aria-label={t("footer.explore")} className="space-y-3 text-sm">
          <h2 className="font-display text-base font-semibold">{t("footer.explore")}</h2>
          <ul className="space-y-2 text-blush/85">
            <li><Link href="/shop" className="hover:underline">{t("nav.shop")}</Link></li>
            <li><Link href="/offers" className="hover:underline">{t("nav.offers")}</Link></li>
            <li><Link href="/best-sellers" className="hover:underline">{t("nav.bestSellers")}</Link></li>
            <li><Link href="/new" className="hover:underline">{t("nav.newArrivals")}</Link></li>
            <li><Link href="/about" className="hover:underline">{t("nav.about")}</Link></li>
            <li><Link href="/contact" className="hover:underline">{t("nav.contact")}</Link></li>
            <li><Link href="/cart" className="hover:underline">{t("nav.cart")}</Link></li>
            <li><Link href="/track" className="hover:underline">{t("nav.track")}</Link></li>
          </ul>
        </nav>
        <div className="space-y-3 text-sm">
          <h2 className="font-display text-base font-semibold">{t("footer.contact")}</h2>
          <ul className="space-y-2 text-blush/85">
            {wa && <li><a href={`https://wa.me/${wa}`} className="hover:underline" dir="ltr">{t("footer.whatsapp")}: +{wa}</a></li>}
            {contact.phone && <li><a href={`tel:${contact.phone.replace(/[^\d+]/g, "")}`} className="hover:underline" dir="ltr">{t("footer.phone")}: {contact.phone}</a></li>}
            {contact.email && <li><a href={`mailto:${contact.email}`} className="hover:underline">{contact.email}</a></li>}
            {address && <li>{address}</li>}
            {socials.map((s) => safeHref(s.href) && <li key={s.label}><a href={safeHref(s.href)!} target="_blank" rel="noopener noreferrer" className="hover:underline">{s.label}</a></li>)}
            {!wa && !contact.phone && !contact.email && !address && socials.length === 0 && <li>{t("contact.none")}</li>}
          </ul>
        </div>
      </div>
      <div className="border-t border-blush/15 py-5 text-center text-xs text-blush/70">{t("footer.rights", { year: new Date().getFullYear() })}</div>
    </footer>
  );
}
