import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { ContactSettings } from "@/server/content";
import { whatsappDigits } from "@/server/content";
import { ConsentReset } from "@/components/tracking/consent-banner";
import { Logo } from "./logo";

export async function Footer({ locale, contact, about, hasPolicies }: { locale: string; contact: ContactSettings; about?: string; hasPolicies?: boolean }) {
  const t = await getTranslations({ locale, namespace: "Store" });
  const wa = whatsappDigits(contact.whatsapp_number);
  const address = locale === "ar" ? contact.address_ar || contact.address_en : contact.address_en || contact.address_ar;
  const socials = [
    contact.instagram && { label: "Instagram", href: contact.instagram },
    contact.facebook && { label: "Facebook", href: contact.facebook },
  ].filter(Boolean) as { label: string; href: string }[];
  const safeHref = (h: string) => (/^https?:\/\//i.test(h) ? h : null);
  const PATHS = {
    Instagram: "M12 2.2c3.2 0 3.6 0 4.8.1 3.3.1 4.8 1.7 4.9 4.9.1 1.3.1 1.6.1 4.8s0 3.6-.1 4.8c-.1 3.2-1.7 4.8-4.9 4.9-1.3.1-1.6.1-4.8.1s-3.6 0-4.8-.1c-3.3-.1-4.8-1.7-4.9-4.9C2.2 15.6 2.2 15.2 2.2 12s0-3.6.1-4.8C2.4 3.9 4 2.4 7.2 2.3 8.4 2.2 8.8 2.2 12 2.2zM12 0C8.7 0 8.3 0 7.1.1 2.7.3.3 2.7.1 7.1 0 8.3 0 8.7 0 12s0 3.7.1 4.9c.2 4.4 2.6 6.8 7 7C8.3 24 8.7 24 12 24s3.7 0 4.9-.1c4.4-.2 6.8-2.6 7-7 .1-1.2.1-1.6.1-4.9s0-3.7-.1-4.9c-.2-4.4-2.6-6.8-7-7C15.700 0 15.300 0 12 0zm0 5.800a6.200 6.200 0 100 12.400 6.200 6.200 0 000-12.400zM12 16a4 4 0 110-8 4 4 0 010 8zm6.400-11.800a1.400 1.400 0 100 2.900 1.400 1.400 0 000-2.900z",
    Facebook: "M24 12.070C24 5.410 18.630 0 12 0S0 5.400 0 12.070C0 18.100 4.390 23.090 10.130 24v-8.440H7.080v-3.490h3.040V9.410c0-3.020 1.800-4.700 4.540-4.700 1.310 0 2.690.240 2.690.240v2.970h-1.520c-1.490 0-1.960.930-1.960 1.890v2.260h3.330l-.530 3.490h-2.800V24C19.620 23.090 24 18.100 24 12.070z",
    WhatsApp: "M17.470 14.380c-.3-.15-1.760-.87-2.030-.97-.27-.1-.47-.15-.67.15-.2.300-.77.970-.94 1.170-.17.200-.35.220-.64.070-.3-.15-1.260-.46-2.400-1.480-.89-.79-1.490-1.770-1.660-2.070-.17-.3-.02-.46.130-.61.130-.13.300-.35.450-.52.150-.17.200-.3.300-.5.100-.2.050-.37-.02-.52-.07-.15-.67-1.610-.92-2.210-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.070-.79.370-.27.300-1.040 1.020-1.040 2.480s1.070 2.880 1.220 3.080c.15.200 2.100 3.200 5.080 4.490.71.310 1.260.49 1.690.63.710.230 1.360.2 1.870.12.570-.08 1.760-.72 2.010-1.410.25-.7.250-1.290.17-1.410-.07-.13-.27-.2-.57-.35zM12.050 21.800h-.01a9.870 9.870 0 01-5.030-1.380l-.36-.21-3.740.98 1-3.650-.24-.37a9.860 9.860 0 01-1.510-5.260c0-5.450 4.440-9.880 9.890-9.880 2.640 0 5.120 1.030 6.990 2.900a9.820 9.820 0 012.890 6.990c0 5.450-4.440 9.880-9.880 9.880zM20.500 3.490A11.800 11.800 0 0012.050 0C5.500 0 .160 5.340.160 11.890c0 2.100.55 4.140 1.590 5.950L.06 24l6.300-1.650a11.880 11.880 0 005.680 1.450h.01c6.550 0 11.890-5.340 11.890-11.890 0-3.180-1.240-6.160-3.480-8.420z",
  };
  const icons = [
    contact.instagram && safeHref(contact.instagram) && { label: "Instagram", href: contact.instagram, path: PATHS.Instagram },
    contact.facebook && safeHref(contact.facebook) && { label: "Facebook", href: contact.facebook, path: PATHS.Facebook },
    wa && { label: "WhatsApp", href: `https://wa.me/${wa}`, path: PATHS.WhatsApp },
  ].filter(Boolean) as { label: string; href: string; path: string }[];
  return (
    <footer className="print:hidden on-plum mt-24 rounded-t-[2.5rem] bg-plum text-blush">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-3 lg:px-8">
        <div className="space-y-4">
          <Logo className="text-blush" markClass="h-12" />
          <p className="max-w-xs text-sm text-blush/80">{about ?? t("footer.payments")}</p>
          <div className="flex items-center gap-3 pt-1">
            {icons.map((i) => (
              <a key={i.label} href={i.href} target="_blank" rel="noopener noreferrer" aria-label={i.label} className="grid h-10 w-10 place-items-center rounded-full border border-blush/30 text-blush transition hover:bg-blush hover:text-plum">
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true"><path d={i.path} /></svg>
              </a>
            ))}
          </div>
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
            {hasPolicies && <li><Link href="/policies" className="hover:underline">{t("policies.title")}</Link></li>}
            <li><ConsentReset /></li>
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
