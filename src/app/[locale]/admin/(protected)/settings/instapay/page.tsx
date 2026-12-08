import { getTranslations, setRequestLocale } from "next-intl/server";
import { Flash } from "@/components/admin/flash";
import { readInstapay } from "@/server/admin-data";
import { saveInstapayAction } from "@/server/admin-actions";
import { requireStaffPage } from "@/server/auth";

export const dynamic = "force-dynamic";
const field = "w-full rounded-xl border border-plum/20 bg-white px-3 py-2 text-sm font-normal";

export default async function InstapaySettingsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { locale } = await params;
  const sp = await searchParams;
  setRequestLocale(locale);
  await requireStaffPage(locale, "settings.manage_sensitive");
  const t = await getTranslations({ locale, namespace: "Admin.instapay" });
  const tc = await getTranslations({ locale, namespace: "Admin.common" });
  const v = await readInstapay();
  return (
    <>
      <h1 className="text-3xl font-bold">{t("title")}</h1>
      <p className="text-plum-500">{t("lead")}</p>
      {!v.link && !v.account_handle && <p className="rounded-2xl bg-amber-50 p-4 text-sm">{t("missing")}</p>}
      <Flash ok={sp.ok} err={sp.err} okText={sp.ok === "saved" ? t("saved") : null} errText={sp.err ? (["forbidden", "invalid", "failed"].includes(sp.err) ? tc(sp.err) : tc("failed")) : null} />
      <form action={saveInstapayAction} className="grid grid-cols-1 gap-4 rounded-2xl bg-white p-5 sm:grid-cols-2">
        <input type="hidden" name="locale" value={locale} />
        <label className="space-y-1 text-sm font-semibold sm:col-span-2">{t("link")}<input name="link" type="url" dir="ltr" maxLength={500} placeholder="https://ipn.eg/…" defaultValue={v.link ?? ""} className={field} /></label>
        <label className="space-y-1 text-sm font-semibold">{t("accountName")}<input name="account_name" maxLength={120} defaultValue={v.account_name ?? ""} className={field} /></label>
        <label className="space-y-1 text-sm font-semibold">{t("accountHandle")}<input name="account_handle" dir="ltr" maxLength={120} defaultValue={v.account_handle ?? ""} className={field} /></label>
        <label className="space-y-1 text-sm font-semibold">{t("instructionsEn")}<textarea name="instructions_en" rows={4} maxLength={1000} defaultValue={v.instructions_en ?? ""} className={field} /></label>
        <label className="space-y-1 text-sm font-semibold">{t("instructionsAr")}<textarea name="instructions_ar" rows={4} maxLength={1000} dir="rtl" defaultValue={v.instructions_ar ?? ""} className={field} /></label>
        <button className="rounded-full bg-plum px-5 py-2 text-sm font-semibold text-blush sm:col-span-2 sm:w-fit">{tc("save")}</button>
      </form>
    </>
  );
}
