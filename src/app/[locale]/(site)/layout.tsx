import { getTranslations, setRequestLocale } from "next-intl/server";
import { CartProvider } from "@/components/store/cart-provider";
import { Footer } from "@/components/store/footer";
import { Header } from "@/components/store/header";
import { ConsentBanner } from "@/components/tracking/consent-banner";
import { MetaPixel } from "@/components/tracking/meta-pixel";
import { SiteAnalytics } from "@/components/tracking/site-analytics";
import { WhatsAppButton } from "@/components/store/whatsapp-button";
import { getContent, getPublicSettings, policySections, whatsappDigits } from "@/server/content";

export const dynamic = "force-dynamic";

export default async function SiteLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Store" });
  const [{ contact, availability, policies }, content] = await Promise.all([getPublicSettings(), getContent(locale, ["site.footer"])]);
  const waDigits = whatsappDigits(contact.whatsapp_number);
  const closedMsg = locale === "ar" ? availability.message_ar : availability.message_en;
  return (
    <CartProvider>
      <a href="#main" className="sr-only z-50 rounded-full bg-plum px-4 py-2 text-blush focus:not-sr-only focus:fixed focus:start-4 focus:top-4">{t("skip")}</a>
      {!availability.open && <p role="status" className="bg-plum px-4 py-2 text-center text-sm text-blush">{closedMsg || t("closed")}</p>}
      <Header locale={locale} />
      <main id="main" className="min-h-[60vh]">{children}</main>
      <Footer locale={locale} contact={contact} about={content["site.footer"]?.about as string | undefined} hasPolicies={policySections(policies, locale).length > 0} />
      {waDigits && <WhatsAppButton digits={waDigits} />}
      <MetaPixel />
      <SiteAnalytics />
      <ConsentBanner />
    </CartProvider>
  );
}
