import { getTranslations, setRequestLocale } from "next-intl/server";
import { ErpFlash } from "@/components/admin/erp-flash";
import { StockForm } from "@/components/admin/stock-form";
import { listStock, recentMovements } from "@/server/admin-catalog";
import { requireStaffPage } from "@/server/auth";
import { adjustStockAction, setThresholdAction } from "@/server/erp-actions";

export const dynamic = "force-dynamic";
const small = "rounded-xl border border-plum/20 bg-white px-3 py-2 text-sm";

export default async function InventoryPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ q?: string; low?: string; ok?: string; err?: string }> }) {
  const { locale } = await params; const sp = await searchParams;
  setRequestLocale(locale);
  const { permissions } = await requireStaffPage(locale, "inventory.view");
  const t = await getTranslations({ locale, namespace: "Admin.inventory" });
  const canManage = permissions.includes("inventory.manage");
  const [all, moves] = await Promise.all([listStock(locale), recentMovements(locale)]);
  const needle = (sp.q ?? "").trim().toLowerCase();
  const rows = all.filter((r) => (!needle || `${r.product} ${r.label} ${r.sku}`.toLowerCase().includes(needle)) && (sp.low !== "1" || r.quantity <= r.threshold));
  const state = (r: { quantity: number; threshold: number }) => r.quantity === 0 ? "out" : r.quantity <= r.threshold ? "low" : "ok";
  const STYLE = { out: "bg-red-100 text-red-900", low: "bg-amber-100 text-amber-900", ok: "bg-green-100 text-green-900" } as const;
  const when = (iso: string) => new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" }).format(new Date(iso));
  return (
    <>
      <div><h1 className="text-3xl font-bold">{t("title")}</h1><p className="text-plum-500">{t("lead")}</p></div>
      <ErpFlash ok={sp.ok} err={sp.err} />
      <div className="flex flex-wrap gap-3 text-sm">
        <span className="rounded-full bg-red-100 px-4 py-1.5 font-semibold text-red-900">{t("states.out")}: {all.filter((r) => state(r) === "out").length}</span>
        <span className="rounded-full bg-amber-100 px-4 py-1.5 font-semibold text-amber-900">{t("states.low")}: {all.filter((r) => state(r) === "low").length}</span>
      </div>
      <form className="flex flex-wrap items-center gap-2" role="search">
        <input name="q" defaultValue={sp.q ?? ""} placeholder={t("search")} aria-label={t("search")} className="min-w-56 flex-1 rounded-full border border-plum/20 bg-white px-4 py-2.5 text-sm" />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="low" value="1" defaultChecked={sp.low === "1"} className="h-4 w-4 accent-plum" />{t("lowOnly")}</label>
        <button className="rounded-full border-2 border-plum px-5 py-2 text-sm font-semibold">{t("filter")}</button>
      </form>
      {rows.length === 0 ? <p className="rounded-2xl bg-white p-8 text-center text-plum-500">{t("none")}</p> : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.variantId} className="space-y-3 rounded-2xl bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0"><p className="font-bold">{r.product}{r.label ? ` · ${r.label}` : ""}</p><p className="text-xs text-plum-500" dir="ltr">{r.sku}{r.active ? "" : ` · ${t("hidden")}`}</p></div>
                <div className="flex items-center gap-3"><span className={`rounded-full px-3 py-1 text-xs font-semibold ${STYLE[state(r)]}`}>{t(`states.${state(r)}`)}</span><span className="text-2xl font-bold tabular-nums">{r.quantity}</span></div>
              </div>
              {canManage && (
                <div className="space-y-3 border-t border-plum/10 pt-3">
                <StockForm locale={locale} variantId={r.variantId} quantity={r.quantity} back="inventory" labels={{ qty: t("have"), save: t("saveQty"), out: t("markOut") }} />
                <details><summary className="cursor-pointer text-xs font-semibold text-plum-500">{t("more")}</summary>
                <div className="mt-3 flex flex-wrap items-end gap-3">
                  <form action={adjustStockAction} className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="locale" value={locale} /><input type="hidden" name="variant" value={r.variantId} /><input type="hidden" name="back" value="inventory" />
                    <label className="flex flex-col gap-1 text-xs font-semibold">{t("kind")}
                      <select name="kind" className={small}><option value="RECEIVE">{t("kinds.RECEIVE")}</option><option value="DAMAGE">{t("kinds.DAMAGE")}</option><option value="MANUAL_CORRECTION">{t("kinds.MANUAL_CORRECTION")}</option></select>
                    </label>
                    <label className="flex flex-col gap-1 text-xs font-semibold">{t("qty")}<input name="qty" type="number" step="1" required inputMode="numeric" className={`${small} w-24`} /></label>
                    <label className="flex flex-col gap-1 text-xs font-semibold">{t("reason")}<input name="reason" maxLength={300} placeholder={t("reasonHint")} className={`${small} w-56`} /></label>
                    <button className="rounded-full bg-plum px-5 py-2 text-sm font-semibold text-blush">{t("apply")}</button>
                  </form>
                  <form action={setThresholdAction} className="flex items-end gap-2">
                    <input type="hidden" name="locale" value={locale} /><input type="hidden" name="variant" value={r.variantId} />
                    <label className="flex flex-col gap-1 text-xs font-semibold">{t("threshold")}<input name="threshold" type="number" min="0" step="1" defaultValue={r.threshold} inputMode="numeric" className={`${small} w-24`} /></label>
                    <button className="rounded-full border border-plum px-4 py-2 text-sm font-semibold">{t("saveThreshold")}</button>
                  </form>
                </div>
                </details>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <section className="space-y-3">
        <h2 className="text-xl font-bold">{t("movements")}</h2>
        {moves.length === 0 ? <p className="rounded-2xl bg-white p-6 text-center text-sm text-plum-500">{t("noMovements")}</p> : (
          <ul className="divide-y divide-plum/10 rounded-2xl bg-white text-sm">
            {moves.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <div><p className="font-semibold">{m.item}</p><p className="text-xs text-plum-500">{t(`kinds.${m.type}` as "kinds.RECEIVE")}{m.reason ? ` · ${m.reason}` : ""}{m.by ? ` · ${m.by}` : ""}</p></div>
                <div className="text-end"><p className={`font-bold tabular-nums ${m.delta < 0 ? "text-red-700" : "text-green-800"}`} dir="ltr">{m.delta > 0 ? "+" : ""}{m.delta} <span className="text-plum-300">({m.from} → {m.to})</span></p><p className="text-xs text-plum-500">{when(m.at)}</p></div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
