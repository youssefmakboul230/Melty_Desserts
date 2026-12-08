import { getTranslations, setRequestLocale } from "next-intl/server";
import { ConfirmButton } from "@/components/admin/confirm-button";
import { ErpFlash } from "@/components/admin/erp-flash";
import { isoToCairoLocal } from "@/lib/admin/range";
import { listCategoryOptions, listProducts } from "@/server/admin-catalog";
import { staffDb } from "@/server/admin-data";
import { requireStaffPage } from "@/server/auth";
import { createOfferAction, deleteOfferAction, toggleOfferAction } from "@/server/finance-actions";

export const dynamic = "force-dynamic";
const clock = () => Date.now();
const input = "w-full rounded-2xl border border-plum/20 bg-white px-4 py-3 text-base";

export default async function OffersPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { locale } = await params; const sp = await searchParams;
  setRequestLocale(locale);
  await requireStaffPage(locale, "catalog.manage");
  const t = await getTranslations({ locale, namespace: "Admin.offers" });
  const db = await staffDb();
  const [{ data }, cats, prods] = await Promise.all([
    db.from("offers").select("id, name_en, name_ar, scope, percent, category_id, product_id, starts_at, ends_at, is_active").order("created_at", { ascending: false }),
    listCategoryOptions(locale), listProducts(locale, "", ""),
  ]);
  const now = clock();
  const when = (iso: string | null) => (iso ? new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" }).format(new Date(iso)) : null);
  const status = (o: { is_active: boolean; starts_at: string | null; ends_at: string | null }) =>
    !o.is_active ? "off" : o.starts_at && Date.parse(o.starts_at) > now ? "scheduled" : o.ends_at && Date.parse(o.ends_at) <= now ? "ended" : "live";
  const chip: Record<string, string> = { live: "bg-green-100 text-green-900", scheduled: "bg-amber-100 text-amber-900", ended: "bg-plum/10 text-plum-500", off: "bg-plum/10 text-plum-500" };
  const target = (o: { scope: string; category_id: string | null; product_id: string | null }) =>
    o.scope === "ALL" ? t("scopeAll") : o.scope === "CATEGORY" ? `${t("scopeCategory")}: ${cats.find((c) => c.id === o.category_id)?.name ?? "—"}` : `${t("scopeProduct")}: ${prods.find((p) => p.id === o.product_id)?.name ?? "—"}`;
  const offers = data ?? [];
  return (
    <>
      <div><h1 className="text-3xl font-bold">{t("title")}</h1><p className="text-plum-500">{t("lead")}</p></div>
      <ErpFlash ok={sp.ok} err={sp.err} />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <section className="space-y-4 rounded-3xl bg-white p-6">
          <h2 className="text-xl font-bold">{t("list")}</h2>
          {offers.length === 0 ? <p className="text-sm text-plum-500">{t("none")}</p> : (
            <ul className="divide-y divide-plum/10 text-sm">
              {offers.map((o) => { const st = status(o); return (
                <li key={o.id} className="space-y-2 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold">{locale === "ar" ? o.name_ar : o.name_en} <span className="tabular-nums">· −{Number(o.percent)}%</span></p>
                    <span className={`rounded-full px-3 py-1 text-xs font-semibold ${chip[st]}`}>{t(`status.${st}`)}</span>
                  </div>
                  <p className="text-plum-500">{target(o)}</p>
                  <p className="text-xs text-plum-500">{when(o.starts_at) ?? t("noStart")} → {when(o.ends_at) ?? t("noEnd")}</p>
                  <div className="flex flex-wrap gap-2">
                    <form action={toggleOfferAction}><input type="hidden" name="locale" value={locale} /><input type="hidden" name="id" value={o.id} /><input type="hidden" name="on" value={o.is_active ? "0" : "1"} /><button className="rounded-full border border-plum px-4 py-1.5 text-xs font-semibold">{o.is_active ? t("turnOff") : t("turnOn")}</button></form>
                    <form action={deleteOfferAction}><input type="hidden" name="locale" value={locale} /><input type="hidden" name="id" value={o.id} /><ConfirmButton message={t("confirmDelete")} className="rounded-full border border-red-300 px-4 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-50">{t("delete")}</ConfirmButton></form>
                  </div>
                </li>
              ); })}
            </ul>
          )}
        </section>
        <form action={createOfferAction} className="space-y-3 rounded-3xl bg-white p-6">
          <input type="hidden" name="locale" value={locale} />
          <h2 className="text-lg font-bold">{t("new")}</h2>
          <p className="text-xs text-plum-500">{t("rule")}</p>
          <label className="flex flex-col gap-1.5 text-sm font-medium">{t("nameEn")}<input name="name_en" required maxLength={120} className={input} dir="ltr" /></label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">{t("nameAr")}<input name="name_ar" required maxLength={120} className={input} dir="rtl" /></label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">{t("percent")}<input name="percent" type="number" step="0.5" min="0.5" max="90" required inputMode="decimal" className={input} /></label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">{t("scope")}
            <select name="scope" defaultValue="ALL" className={input}><option value="ALL">{t("scopeAll")}</option><option value="CATEGORY">{t("scopeCategory")}</option><option value="PRODUCT">{t("scopeProduct")}</option></select></label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">{t("category")}
            <select name="category" className={input}><option value="">—</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">{t("product")}
            <select name="product" className={input}><option value="">—</option>{prods.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">{t("starts")}<input type="datetime-local" name="starts_at" defaultValue={isoToCairoLocal(null)} className={input} /></label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">{t("ends")}<input type="datetime-local" name="ends_at" className={input} /></label>
          <p className="text-xs text-plum-500">{t("cairoNote")}</p>
          <label className="flex items-center gap-3 text-sm font-medium"><input type="checkbox" name="is_active" defaultChecked className="h-5 w-5 accent-plum" />{t("activeNow")}</label>
          <button className="rounded-full bg-plum px-6 py-3 text-sm font-semibold text-blush">{t("save")}</button>
        </form>
      </div>
    </>
  );
}
