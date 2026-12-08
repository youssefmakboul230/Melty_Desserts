import { getTranslations, setRequestLocale } from "next-intl/server";
import { BarChart, HBars, Kpi } from "@/components/admin/charts";
import { RangePicker } from "@/components/admin/range-picker";
import { Link } from "@/i18n/navigation";
import { parseRange } from "@/lib/admin/range";
import { formatMoney } from "@/lib/store/money";
import { dayLabel, getDaily, getProductReport, getSummary } from "@/server/admin-reports";
import { requireStaffPage } from "@/server/auth";

export const dynamic = "force-dynamic";

export default async function ProfitPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ range?: string; from?: string; to?: string }> }) {
  const { locale } = await params; const sp = await searchParams;
  setRequestLocale(locale);
  await requireStaffPage(locale, "finance.view");
  const t = await getTranslations({ locale, namespace: "Admin.reports" });
  const r = parseRange(sp);
  const [sum, daily, products] = await Promise.all([getSummary(r), getDaily(r), getProductReport(r)]);
  const money = (v: number) => formatMoney(v, locale as "en" | "ar");
  const count = (v: number) => new Intl.NumberFormat(locale === "ar" ? "ar-EG" : "en-GB").format(v);
  const name = (p: { nameEn: string; nameAr: string }) => (locale === "ar" ? p.nameAr : p.nameEn);
  const cogs = sum.cogs ?? 0; const expenses = sum.expenses ?? 0;
  const gross = sum.itemsNet - cogs; const net = gross - expenses;
  const missing = sum.linesWithoutCost ?? 0;
  const byProfit = [...products].sort((a, b) => (b.profit ?? 0) - (a.profit ?? 0));
  const byQty = [...products].sort((a, b) => b.qty - a.qty);
  const byOrders = [...products].sort((a, b) => b.orders - a.orders);
  const margin = (p: { revenue: number; profit: number | null }) => (p.profit === null || p.revenue <= 0 ? "—" : `${Math.round((p.profit / p.revenue) * 100)}%`);
  return (
    <>
      <div><h1 className="text-3xl font-bold">{t("profit.title")}</h1><p className="text-plum-500">{t("profit.lead")}</p></div>
      <RangePicker locale={locale} base="/admin/profit" range={r} />
      {missing > 0 && <p role="status" className="rounded-2xl bg-amber-50 px-4 py-3 text-sm">{t("profit.missingCost", { n: missing })} <Link href="/admin/catalog" className="font-semibold underline underline-offset-4">{t("profit.addCosts")}</Link></p>}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Kpi label={t("profit.revenue")} value={money(sum.itemsNet)} hint={t("profit.revenueHint")} />
        <Kpi label={t("profit.cogs")} value={money(cogs)} />
        <Kpi label={t("profit.gross")} value={money(gross)} tone={gross < 0 ? "bad" : undefined} />
        <Kpi label={t("profit.expenses")} value={money(expenses)} hint={t("profit.expensesHint")} />
        <Kpi label={t("profit.net")} value={money(net)} tone={net < 0 ? "bad" : "good"} />
      </div>
      <p className="text-xs text-plum-500">{t("profit.deliveryNote", { amount: money(sum.delivery) })}</p>
      <section className="rounded-3xl bg-white p-5"><BarChart label={t("charts.salesPerDay")} data={daily.map((d) => ({ label: dayLabel(d.day, locale), value: d.itemsNet }))} format={money} /></section>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="space-y-4 rounded-3xl bg-white p-6"><h2 className="text-lg font-bold">{t("profit.mostProfitable")}</h2>{products.length ? <HBars rows={byProfit.slice(0, 5).map((p) => ({ label: name(p), value: p.profit ?? 0, sub: margin(p) }))} format={money} /> : <p className="text-sm text-plum-500">{t("empty")}</p>}</section>
        <section className="space-y-4 rounded-3xl bg-white p-6"><h2 className="text-lg font-bold">{t("profit.bestSellers")}</h2>{products.length ? <HBars rows={byQty.slice(0, 5).map((p) => ({ label: name(p), value: p.qty }))} format={count} /> : <p className="text-sm text-plum-500">{t("empty")}</p>}</section>
        <section className="space-y-4 rounded-3xl bg-white p-6"><h2 className="text-lg font-bold">{t("profit.mostOrdered")}</h2>{products.length ? <HBars rows={byOrders.slice(0, 5).map((p) => ({ label: name(p), value: p.orders }))} format={count} /> : <p className="text-sm text-plum-500">{t("empty")}</p>}</section>
      </div>
      <section className="space-y-3 rounded-3xl bg-white p-6">
        <h2 className="text-xl font-bold">{t("profit.perProduct")}</h2>
        {products.length === 0 ? <p className="text-sm text-plum-500">{t("empty")}</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] text-sm">
              <thead><tr className="text-xs font-semibold text-plum-500">{["product", "units", "orders", "revenue", "cost", "profit", "margin"].map((k) => <th key={k} className="p-2 text-start">{t(`profit.cols.${k}`)}</th>)}</tr></thead>
              <tbody>
                {byProfit.map((p) => (
                  <tr key={p.productId} className="border-t border-plum/10">
                    <td className="p-2 font-medium">{name(p)}{(p.linesWithoutCost ?? 0) > 0 ? <span className="ms-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">{t("profit.noCost")}</span> : null}</td>
                    <td className="p-2 tabular-nums">{count(p.qty)}</td><td className="p-2 tabular-nums">{count(p.orders)}</td>
                    <td className="p-2 tabular-nums">{money(p.revenue)}</td><td className="p-2 tabular-nums">{p.cost === null ? "—" : money(p.cost)}</td>
                    <td className={`p-2 font-semibold tabular-nums ${(p.profit ?? 0) < 0 ? "text-red-700" : ""}`}>{p.profit === null ? "—" : money(p.profit)}</td><td className="p-2 tabular-nums">{margin(p)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
