import { getTranslations, setRequestLocale } from "next-intl/server";
import { Flash } from "@/components/admin/flash";
import { formatMoney } from "@/lib/store/money";
import { DeliveryPricingForm } from "@/components/admin/delivery-pricing-form";
import { listZones, readDeliveryPricing } from "@/server/admin-data";
import { deleteZoneAction, saveZoneAction } from "@/server/admin-actions";
import { requireStaffPage } from "@/server/auth";

export const dynamic = "force-dynamic";
const field = "w-full rounded-xl border border-plum/20 bg-white px-3 py-2 text-sm";

export default async function DeliveryPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { locale } = await params;
  const sp = await searchParams;
  setRequestLocale(locale);
  const { permissions } = await requireStaffPage(locale);
  const t = await getTranslations({ locale, namespace: "Admin.delivery" });
  const tc = await getTranslations({ locale, namespace: "Admin.common" });
  const [zones, pricing] = await Promise.all([listZones(), readDeliveryPricing()]);
  const groups = (["CAIRO", "GIZA", "OTHER"] as const).map((key) => ({ key, zones: zones.filter((z) => (z.governorate ?? "OTHER") === key) })).filter((g) => g.zones.length > 0);
  const manage = permissions.includes("delivery.manage");
  const form = (z: Record<string, any> | null) => ( // eslint-disable-line @typescript-eslint/no-explicit-any
    <form action={saveZoneAction} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <input type="hidden" name="locale" value={locale} />{z && <input type="hidden" name="id" value={z.id} />}
      <label className="text-sm font-semibold">{t("nameEn")}<input name="name_en" required maxLength={120} defaultValue={z?.name_en ?? ""} className={`${field} mt-1 font-normal`} /></label>
      <label className="text-sm font-semibold">{t("nameAr")}<input name="name_ar" required maxLength={120} dir="rtl" defaultValue={z?.name_ar ?? ""} className={`${field} mt-1 font-normal`} /></label>
      <label className="text-sm font-semibold">{t("governorate")}<select name="governorate" defaultValue={z?.governorate ?? ""} className={`${field} mt-1 font-normal`}><option value="CAIRO">{t("governorates.CAIRO")}</option><option value="GIZA">{t("governorates.GIZA")}</option><option value="">{t("governorates.OTHER")}</option></select></label>
      <label className="text-sm font-semibold">{t("distanceKm")}<input name="distance_km" type="number" step="0.1" min="0" defaultValue={z?.distance_km ?? ""} className={`${field} mt-1 font-normal`} /></label>
      <label className="text-sm font-semibold">{t("fee")}<input name="fee" type="number" step="0.01" min="0" required defaultValue={z?.fee ?? "0"} className={`${field} mt-1 font-normal`} /></label>
      <label className="text-sm font-semibold">{t("freeFrom")}<input name="free_delivery_threshold" type="number" step="0.01" min="0" defaultValue={z?.free_delivery_threshold ?? ""} className={`${field} mt-1 font-normal`} /></label>
      <label className="text-sm font-semibold">{t("minMinutes")}<input name="est_minutes_min" type="number" min="0" defaultValue={z?.est_minutes_min ?? ""} className={`${field} mt-1 font-normal`} /></label>
      <label className="text-sm font-semibold">{t("maxMinutes")}<input name="est_minutes_max" type="number" min="0" defaultValue={z?.est_minutes_max ?? ""} className={`${field} mt-1 font-normal`} /></label>
      <label className="text-sm font-semibold">{t("order")}<input name="display_order" type="number" min="0" defaultValue={z?.display_order ?? 0} className={`${field} mt-1 font-normal`} /></label>
      <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" name="is_active" defaultChecked={z ? z.is_active : true} /> {tc("active")}</label>
      <button className="rounded-full bg-plum px-5 py-2 text-sm font-semibold text-blush sm:col-span-2 lg:col-span-4 lg:w-fit">{tc("save")}</button>
    </form>
  );
  const okText = sp.ok === "pricing" ? t("messages.pricing") : sp.ok === "saved" ? t("messages.saved") : sp.ok === "deleted" ? t("messages.deleted") : null;
  const errText = sp.err ? (["forbidden", "invalid", "failed"].includes(sp.err) ? tc(sp.err) : tc("failed")) : null;
  return (
    <>
      <h1 className="text-3xl font-bold">{t("title")}</h1>
      <p className="text-plum-500">{t("lead")}</p>
      <Flash ok={sp.ok} err={sp.err} okText={okText} errText={errText} />
      <DeliveryPricingForm value={pricing} canEdit={permissions.includes("settings.manage")} />
      <h2 className="pt-2 text-xl font-bold">{t("zonesTitle")}</h2>
      {zones.length === 0 && <p className="rounded-2xl bg-amber-50 p-4 text-sm">{t("none")}</p>}
      {groups.map((group) => (
        <details key={group.key} open={groups.length === 1} className="space-y-3">
          <summary className="cursor-pointer text-lg font-bold">{t(`governorates.${group.key}`)} ({group.zones.length})</summary>
          <ul className="space-y-3">
            {group.zones.map((z) => (
              <li key={z.id} className="rounded-2xl bg-white p-4">
                <details>
                  <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2"><span className="font-bold">{locale === "ar" ? z.name_ar : z.name_en}</span><span className="text-sm text-plum-500">{z.distance_km != null ? `${t("km", { km: Number(z.distance_km) })} · ` : ""}{formatMoney(Number(z.fee), locale)} · {z.is_active ? tc("active") : tc("inactive")}</span></summary>
                  {manage && <div className="mt-4 space-y-3">{form(z)}<form action={deleteZoneAction}><input type="hidden" name="locale" value={locale} /><input type="hidden" name="id" value={z.id} /><button className="text-sm text-red-800 underline">{tc("delete")}</button></form></div>}
                </details>
              </li>
            ))}
          </ul>
        </details>
      ))}
      {manage && <section className="space-y-3 rounded-2xl bg-white p-5"><h2 className="text-xl font-bold">{t("add")}</h2>{form(null)}</section>}
    </>
  );
}
