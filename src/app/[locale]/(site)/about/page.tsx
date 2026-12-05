import { LogoMark } from "@/components/store/logo";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { pageAlternates } from "@/lib/seo";
import { getContent } from "@/server/content";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const c = (await getContent(locale, ["site.about"]))["site.about"] as { title?: string; body?: string } | undefined;
  return { title: c?.title ?? (await getTranslations({ locale, namespace: "Store.about" }))("title"), description: c?.body?.slice(0, 160), alternates: pageAlternates(locale, "/about") };
}

export default async function AboutPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Store.about" });
  const c = (await getContent(locale, ["site.about"]))["site.about"] as { title?: string; body?: string } | undefined;
  return (
    <div className="mx-auto grid max-w-5xl items-center gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1fr_16rem] lg:px-8">
      <div className="space-y-5">
        <h1 className="font-display text-4xl font-semibold tracking-tight sm:text-5xl">{c?.title ?? t("title")}</h1>
        {c?.body && <p className="whitespace-pre-line text-lg leading-relaxed text-plum-500">{c.body}</p>}
      </div>
      <div aria-hidden="true" className="mx-auto flex aspect-square w-56 items-center justify-center rounded-full bg-blush text-plum md:w-full"><LogoMark className="h-3/5 w-auto" /></div>
    </div>
  );
}
