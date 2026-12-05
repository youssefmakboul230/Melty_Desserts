"use client";
import { useLocale, useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";

export function LanguageSwitcher({ className = "" }: { className?: string }) {
  const locale = useLocale();
  const pathname = usePathname();
  const t = useTranslations("Language");
  const other = locale === "ar" ? "en" : "ar";
  return (
    <Link href={pathname} locale={other} hrefLang={other} lang={other} aria-label={t("label")}
      className={`rounded-full border border-current/30 px-4 py-1.5 text-sm font-medium transition hover:bg-plum hover:text-blush ${className}`}>
      {t("switch")}
    </Link>
  );
}
