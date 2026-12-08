import { getTranslations, setRequestLocale } from "next-intl/server";
import { Flash } from "@/components/admin/flash";
import { isoToCairoLocal } from "@/lib/admin/range";
import { listDiscounts } from "@/server/admin-data";
import { deleteDiscountAction, saveDiscountAction } from "@/server/admin-actions";
import { requireStaffPage } from "@/server/auth";

export const dynamic = "force-dynamic";
const field = "w-full rounded-xl border border-plum/20 bg-white px-3 py-2 text-sm";

export default async function DiscountsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { locale } = await params;
  const sp = await searchParams;
  setRequestLocale(locale);
  const { permissions } = await requireStaffPage(locale, "settings.view");
  const t = await getTranslations({ locale, namespace: "Admin.discounts" });
  const tc = await getTranslations({ locale, namespace: "Admin.common" });
  const to = await getTranslations({ locale, namespace: "Admin.offers" });
  const rows = await listDiscounts();
  const manage = permissions.includes("settings.manage");
  const form = (d: Record<string, any> | null) => ( // eslint-disable-line @typescript-eslint/no-explicit-any
    <form action={saveDiscountAction} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <input type="hidden" name="locale" value={locale} />{d && <input type="hidden" name="id" value={d.id} />}
      <label className="text-sm font-semibold">{t("code")}<input name="code" required maxLength={32} dir="ltr" defaultValue={d?.code ?? ""} className={`${field} mt-1 font-normal uppercase`} /></label>
      <label className="text-sm font-semibold">{t("kind")}<select name="kind" defaultValue={d?.kind ?? "PERCENT"} className={`${field} mt-1 font-normal`}><option value="PERCENT">{t("percent")}</option><option value="FIXED">{t("fixed")}</option></select></label>
      <label className="text-sm font-semibold">{t("value")}<input name="value" type="number" step="0.01" min="0.01" required defaultValue={d?.value ?? ""} className={`${field} mt-1 font-normal`} /></label>
      <label className="text-sm font-semibold">{t("maxDiscount")}<input name="max_discount" type="number" step="0.01" min="0" defaultValue={d?.max_discount ?? ""} className={`${field} mt-1 font-normal`} /></label>
      <label className="text-sm font-semibold">{t("minSubtotal")}<input name="min_subtotal" type="number" step="0.01" min="0" defaultValue={d?.min_subtotal ?? 0} className={`${field} mt-1 font-normal`} /></label>
      <label className="text-sm font-semibold">{t("maxUses")}<input name="max_uses" type="number" min="1" defaultValue={d?.max_uses ?? ""} className={`${field} mt-1 font-normal`} /></label>
      <label className="text-sm font-semibold">{t("starts")}<input name="starts_at" type="datetime-local" defaultValue={isoToCairoLocal(d?.starts_at ?? null)} className={`${field} mt-1 font-normal`} /></label>
      <label className="text-sm font-semibold">{t("ends")}<input name="ends_at" type="datetime-local" defaultValue={isoToCairoLocal(d?.ends_at ?? null)} className={`${field} mt-1 font-normal`} /></label>
      <p className="self-end text-xs text-plum-500">{to("cairoNote")}</p>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="is_active" defaultChecked={d ? d.is_active : true} /> {tc("active")}</label>
      <button className="rounded-full bg-plum px-5 py-2 text-sm font-semibold text-blush sm:col-span-2 lg:col-span-4 lg:w-fit">{tc("save")}</button>
    </form>
  );
  const okText = sp.ok === "saved" ? t("messages.saved") : sp.ok === "deleted" ? t("messages.deleted") : null;
  const errText = sp.err ? (sp.err === "used" || sp.err === "exists" ? t(`errors.${sp.err}`) : ["forbidden", "invalid", "failed"].includes(sp.err) ? tc(sp.err) : tc("failed")) : null;
  return (
    <>
      <h1 className="text-3xl font-bold">{t("title")}</h1>
      <p className="text-plum-500">{t("lead")}</p>
      <Flash ok={sp.ok} err={sp.err} okText={okText} errText={errText} />
      {rows.length === 0 && <p className="rounded-2xl bg-white p-6 text-plum-500">{t("none")}</p>}
      <ul className="space-y-3">
        {rows.map((d) => (
          <li key={d.id} className="rounded-2xl bg-white p-4">
            <details>
              <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2"><span className="font-bold" dir="ltr">{d.code}</span><span className="text-sm text-plum-500">{d.kind === "PERCENT" ? `${d.value}%` : d.value} · {t("uses")}: {d.uses}{d.max_uses ? `/${d.max_uses}` : ""} · {d.is_active ? tc("active") : tc("inactive")}</span></summary>
              {manage && <div className="mt-4 space-y-3">{form(d)}{d.uses === 0 && <form action={deleteDiscountAction}><input type="hidden" name="locale" value={locale} /><input type="hidden" name="id" value={d.id} /><button className="text-sm text-red-800 underline">{tc("delete")}</button></form>}</div>}
            </details>
          </li>
        ))}
      </ul>
      {manage && <section className="space-y-3 rounded-2xl bg-white p-5"><h2 className="text-xl font-bold">{t("add")}</h2>{form(null)}</section>}
    </>
  );
}
