import { getTranslations, setRequestLocale } from "next-intl/server";
import { ErpFlash } from "@/components/admin/erp-flash";
import { listCategoryOptions } from "@/server/admin-catalog";
import { createProductAction } from "@/server/erp-actions";
import { requireStaffPage } from "@/server/auth";

export const dynamic = "force-dynamic";
const input = "w-full rounded-2xl border border-plum/20 bg-white px-4 py-3 text-base";

export default async function NewProductPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { locale } = await params; const sp = await searchParams;
  setRequestLocale(locale);
  const { permissions } = await requireStaffPage(locale, "catalog.manage");
  const t = await getTranslations({ locale, namespace: "Admin.catalog" });
  const cats = await listCategoryOptions(locale);
  const canCost = permissions.includes("finance.manage");
  return (
    <>
      <div><h1 className="text-3xl font-bold">{t("newProduct")}</h1><p className="text-plum-500">{t("newLead")}</p></div>
      <ErpFlash ok={sp.ok} err={sp.err} />
      <form action={createProductAction} className="max-w-2xl space-y-5 rounded-3xl bg-white p-6">
        <input type="hidden" name="locale" value={locale} />
        <label className="flex flex-col gap-1.5 text-sm font-medium">{t("nameEn")}<input name="name_en" required maxLength={200} dir="ltr" className={input} /></label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">{t("nameAr")}<input name="name_ar" required maxLength={200} dir="rtl" className={input} /></label>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-sm font-medium">{t("price")} ({t("egp")})<input name="price" type="number" step="0.01" min="0" required inputMode="decimal" className={input} /></label>
          {canCost && <label className="flex flex-col gap-1.5 text-sm font-medium">{t("cost")} ({t("egp")})<input name="cost" type="number" step="0.01" min="0" inputMode="decimal" className={input} /></label>}
        </div>
        {cats.length > 0 && (
          <fieldset className="space-y-2"><legend className="text-sm font-medium">{t("categories")}</legend>
            <div className="flex flex-wrap gap-2">{cats.map((c) => <label key={c.id} className="flex items-center gap-2 rounded-full border border-plum/20 px-4 py-2 text-sm"><input type="checkbox" name="category" value={c.id} className="accent-plum" />{c.name}</label>)}</div>
          </fieldset>
        )}
        <p className="text-sm text-plum-500">{t("draftNote")}</p>
        <button className="rounded-full bg-plum px-8 py-3 font-semibold text-blush">{t("create")}</button>
      </form>
    </>
  );
}
