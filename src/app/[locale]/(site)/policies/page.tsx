import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { pageAlternates } from "@/lib/seo";
import { getPublicSettings, policySections } from "@/server/content";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return { title: (await getTranslations({ locale, namespace: "Store.policies" }))("title"), alternates: pageAlternates(locale, "/policies") };
}

export default async function PoliciesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Store.policies" });
  const sections = policySections((await getPublicSettings()).policies, locale);
  if (!sections.length) notFound();
  return (
    <div className="mx-auto max-w-3xl space-y-8 px-4 py-14 sm:px-6">
      <h1 className="font-display text-4xl font-semibold tracking-tight">{t("title")}</h1>
      {sections.map((s) => (
        <section key={s.key} className="space-y-3 rounded-3xl bg-blush-50 p-6">
          <h2 className="font-display text-2xl font-semibold">{t(s.key)}</h2>
          <p className="whitespace-pre-line leading-relaxed text-plum-500">{s.body}</p>
        </section>
      ))}
    </div>
  );
}
