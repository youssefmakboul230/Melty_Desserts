import { getTranslations, setRequestLocale } from "next-intl/server";
import { ConfirmButton } from "@/components/admin/confirm-button";
import { ErpFlash } from "@/components/admin/erp-flash";
import { listMenuOptions, type MenuOption } from "@/server/admin-catalog";
import { requireStaffPage } from "@/server/auth";
import { deleteOptionAction, saveOptionAction } from "@/server/erp-actions";

export const dynamic = "force-dynamic";
const input = "w-full rounded-2xl border border-plum/20 bg-white px-3 py-2 text-sm";
const KINDS = ["CHOCOLATE", "FILLING", "NUT", "SHAPE"] as const;

export default async function OptionsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { locale } = await params; const sp = await searchParams;
  setRequestLocale(locale);
  const { permissions } = await requireStaffPage(locale, "catalog.view");
  const canManage = permissions.includes("catalog.manage");
  const t = await getTranslations({ locale, namespace: "Admin.options" });
  const all = await listMenuOptions();
  const row = (kind: string, o?: MenuOption) => (
    <form action={saveOptionAction} className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_5rem_auto]">
      <input type="hidden" name="locale" value={locale} /><input type="hidden" name="kind" value={kind} />{o && <input type="hidden" name="id" value={o.id} />}
      <label className="flex flex-col gap-1 text-xs font-medium">{t("nameEn")}<input name="name_en" required maxLength={80} dir="ltr" defaultValue={o?.nameEn} className={input} /></label>
      <label className="flex flex-col gap-1 text-xs font-medium">{t("nameAr")}<input name="name_ar" required maxLength={80} dir="rtl" defaultValue={o?.nameAr} className={input} /></label>
      <label className="flex flex-col gap-1 text-xs font-medium">{t("order")}<input name="order" type="number" min={0} max={999} defaultValue={o?.order ?? 0} className={input} /></label>
      <button disabled={!canManage} className="rounded-full border-2 border-plum px-5 py-1.5 text-sm font-semibold disabled:opacity-40">{o ? t("save") : t("add")}</button>
    </form>
  );
  return (
    <>
      <div><h1 className="text-3xl font-bold">{t("title")}</h1><p className="text-plum-500">{t("lead")}</p></div>
      <ErpFlash ok={sp.ok} err={sp.err} />
      {KINDS.map((kind) => (
        <section key={kind} className="space-y-3 rounded-3xl bg-white p-5">
          <h2 className="text-xl font-bold">{t(`kinds.${kind}`)}</h2>
          {all.filter((o) => o.kind === kind).map((o) => (
            <div key={o.id} className="space-y-1 border-b border-plum/10 pb-3">
              {row(kind, o)}
              {canManage && (
                <form action={deleteOptionAction}><input type="hidden" name="locale" value={locale} /><input type="hidden" name="id" value={o.id} />
                  <ConfirmButton message={t("confirm")} className="text-xs font-semibold text-red-800 underline underline-offset-4">{t("delete")}</ConfirmButton>
                </form>
              )}
            </div>
          ))}
          {canManage && row(kind)}
        </section>
      ))}
    </>
  );
}
