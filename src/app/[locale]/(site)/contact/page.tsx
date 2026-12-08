import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { pageAlternates } from "@/lib/seo";
import { getPublicSettings, whatsappDigits } from "@/server/content";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return { title: (await getTranslations({ locale, namespace: "Store.contact" }))("title"), alternates: pageAlternates(locale, "/contact") };
}

export default async function ContactPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Store" });
  const { contact } = await getPublicSettings();
  const wa = whatsappDigits(contact.whatsapp_number);
  const address = locale === "ar" ? contact.address_ar || contact.address_en : contact.address_en || contact.address_ar;
  const http = (h: string) => (/^https?:\/\//i.test(h) ? h : null);
  const rows = [
    wa && { label: t("footer.whatsapp"), value: `+${wa}`, href: `https://wa.me/${wa}`, ltr: true },
    contact.phone && { label: t("footer.phone"), value: contact.phone, href: `tel:${contact.phone.replace(/[^\d+]/g, "")}`, ltr: true },
    contact.email && { label: t("footer.email"), value: contact.email, href: `mailto:${contact.email}` },
    address && { label: t("contact.address"), value: address },
    http(contact.instagram) && { label: "Instagram", value: contact.instagram, href: http(contact.instagram)! },
    http(contact.facebook) && { label: "Facebook", value: contact.facebook, href: http(contact.facebook)! },
  ].filter(Boolean) as { label: string; value: string; href?: string; ltr?: boolean }[];
  return (
    <div className="mx-auto max-w-3xl space-y-8 px-4 py-14 sm:px-6">
      <div className="space-y-3"><h1 className="font-display text-4xl font-semibold tracking-tight sm:text-5xl">{t("contact.title")}</h1><p className="text-lg text-plum-500">{t("contact.intro")}</p></div>
      {rows.length === 0 ? <p className="rounded-3xl bg-blush-50 p-6">{t("contact.none")}</p> : (
        <dl className="divide-y divide-plum/15 rounded-3xl bg-blush-50 px-6">
          {rows.map((r) => (
            <div key={r.label} className="flex flex-wrap items-baseline justify-between gap-2 py-4">
              <dt className="font-semibold">{r.label}</dt>
              <dd dir={r.ltr ? "ltr" : undefined} className="min-w-0 max-w-full break-all">{r.href ? <a href={r.href} {...(r.href.startsWith("http") ? { target: "_blank", rel: "noopener noreferrer" } : {})} className="underline underline-offset-4">{r.value}</a> : r.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
