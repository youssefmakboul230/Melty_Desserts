import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";
import { Link } from "@/i18n/navigation";

export default function HomePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = use(params);
  setRequestLocale(locale);
  const t = useTranslations();
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 p-8 text-center">
      <h1 className="text-5xl font-bold tracking-tight">{t("Brand.name")}</h1>
      <p className="text-lg">{t("Brand.tagline")}</p>
      <p className="max-w-md text-plum-300">{t("Home.comingSoon")}</p>
      <Link
        href="/"
        locale={locale === "ar" ? "en" : "ar"}
        className="rounded-full bg-plum px-5 py-2 text-blush"
      >
        {t("Language.switch")}
      </Link>
    </main>
  );
}
