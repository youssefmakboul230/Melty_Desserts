import { getTranslations, setRequestLocale } from "next-intl/server";
import { ConfirmButton } from "@/components/admin/confirm-button";
import { ErpFlash } from "@/components/admin/erp-flash";
import { staffDb } from "@/server/admin-data";
import { requireStaffPage } from "@/server/auth";
import { deleteCategoryAction, saveCategoryAction } from "@/server/site-admin-actions";

export const dynamic = "force-dynamic";
const input = "w-full rounded-2xl border border-plum/20 bg-white px-4 py-3 text-base";
const card = "rounded-3xl bg-white p-5 shadow-sm shadow-plum/5";

type Row = { id: string; slug: string; display_order: number; is_active: boolean; category_translations: { locale: string; name: string }[]; product_categories: { product_id: string }[] };

export default async function CategoriesPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { locale } = await params; const sp = await searchParams;
  setRequestLocale(locale);
  const { permissions } = await requireStaffPage(locale, "catalog.view");
  const canManage = permissions.includes("catalog.manage");
  const t = await getTranslations({ locale, namespace: "Admin.categories" });
  const { data } = await (await staffDb()).from("categories").select("id, slug, display_order, is_active, category_translations(locale, name), product_categories(product_id)").order("display_order").limit(200);
  const rows = (data ?? []) as unknown as Row[];
  const name = (r: Row, l: string) => r.category_translations.find((x) => x.locale === l)?.name ?? "";
  const fields = (r?: Row) => (
    <fieldset disabled={!canManage} className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_1fr_6rem_auto]">
      <label className="flex flex-col gap-1 text-sm font-medium">{t("nameEn")}<input name="name_en" required maxLength={120} dir="ltr" defaultValue={r ? name(r, "en") : ""} className={input} /></label>
      <label className="flex flex-col gap-1 text-sm font-medium">{t("nameAr")}<input name="name_ar" required maxLength={120} dir="rtl" defaultValue={r ? name(r, "ar") : ""} className={input} /></label>
      <label className="flex flex-col gap-1 text-sm font-medium">{t("order")}<input name="order" type="number" min={0} max={9999} defaultValue={r?.display_order ?? 0} className={input} /></label>
      <label className="flex items-center gap-2 pb-3 text-sm font-medium"><input type="checkbox" name="active" defaultChecked={r?.is_active ?? true} className="h-5 w-5 accent-plum" />{t("active")}</label>
    </fieldset>
  );
  return (
    <>
      <div><h1 className="text-3xl font-bold">{t("title")}</h1><p className="text-plum-500">{t("lead")}</p></div>
      <ErpFlash ok={sp.ok} err={sp.err} />
      {canManage && (
        <form action={saveCategoryAction} className={`${card} space-y-3 border-2 border-dashed border-plum/25`}>
          <input type="hidden" name="locale" value={locale} />
          <h2 className="text-xl font-bold">{t("add")}</h2>
          {fields()}
          <button className="rounded-full bg-plum px-6 py-2.5 text-sm font-semibold text-blush">{t("add")}</button>
        </form>
      )}
      {rows.length === 0 && <p className="text-plum-500">{t("empty")}</p>}
      <ul className="space-y-3">
        {rows.map((r) => (
          <li key={r.id} className={`${card} space-y-3`}>
            <form action={saveCategoryAction} className="space-y-3">
              <input type="hidden" name="locale" value={locale} /><input type="hidden" name="id" value={r.id} />
              {fields(r)}
              <div className="flex flex-wrap items-center gap-3">
                {canManage && <button className="rounded-full border-2 border-plum px-5 py-2 text-sm font-semibold">{t("save")}</button>}
                <span className="text-sm text-plum-500">{t("products", { n: r.product_categories.length })} · <span dir="ltr">/{r.slug}</span></span>
              </div>
            </form>
            {canManage && r.product_categories.length === 0 && (
              <form action={deleteCategoryAction}><input type="hidden" name="locale" value={locale} /><input type="hidden" name="id" value={r.id} />
                <ConfirmButton message={t("confirmDelete")} className="rounded-full border border-red-300 px-4 py-1.5 text-sm font-semibold text-red-800 hover:bg-red-50">{t("delete")}</ConfirmButton>
              </form>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
