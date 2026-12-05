import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

export default function SiteNotFound() {
  const t = useTranslations("Store");
  return (
    <div className="mx-auto max-w-md space-y-4 px-4 py-24 text-center">
      <h1 className="font-display text-3xl font-semibold">{t("notFound.title")}</h1>
      <p className="text-plum-300">{t("notFound.body")}</p>
      <Link href="/shop" className="inline-block rounded-full bg-plum px-8 py-3 font-semibold text-blush hover:bg-plum-700">{t("common.backToShop")}</Link>
    </div>
  );
}
