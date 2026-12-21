import { getTranslations, setRequestLocale } from "next-intl/server";
import { BarChart, HBars, Kpi } from "@/components/admin/charts";
import { RangePicker } from "@/components/admin/range-picker";
import { StatusBadge } from "@/components/admin/status-badge";
import { Link } from "@/i18n/navigation";
import { parseRange } from "@/lib/admin/range";
import { formatMoney } from "@/lib/store/money";
import { dayLabel, getDaily, getProductReport, getSummary, latestOrders } from "@/server/admin-reports";
import { requireStaffPage } from "@/server/auth";

export const dynamic = "force-dynamic";

export default async function SalesPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ range?: string; from?: string; to?: string }> }) {
  const { locale } = await params; const sp = await searchParams;
  setRequestLocale(locale);
  const { permissions } = await requireStaffPage(locale);
  if (!permissions.includes("reports.view") && !permissions.includes("finance.view")) await requireStaffPage(locale, "reports.view");
  const t = await getTranslations({ locale, namespace: "Admin.reports" });
  const r = parseRange(sp);
  const [sum, daily, products, recent] = await Promise.all([getSummary(r), getDaily(r), getProductReport(r), latestOrders(8)]);
  const money = (v: number) => formatMoney(v, locale as "en" | "ar");
  const count = (v: number) => new Intl.NumberFormat(locale === "ar" ? "ar-EG" : "en-GB").format(v);
  const when = (iso: string) => new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" }).format(new Date(iso));
  const top = products.slice(0, 5);
  return (
    <>
      <div><h1 className="text-3xl font-bold">{t("sales.title")}</h1><p className="text-plum-500">{t("sales.lead")}</p></div>
      <RangePicker locale={locale} base="/admin/sales" range={r} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label={t("kpi.sales")} value={money(sum.totalSales)} hint={t("kpi.salesHint")} />
        <Kpi label={t("kpi.orders")} value={count(sum.orders)} />
        <Kpi label={t("kpi.average")} value={sum.orders ? money(sum.totalSales / sum.orders) : "—"} />
        <Kpi label={t("kpi.items")} value={money(sum.itemsNet)} hint={`${t("kpi.delivery")}: ${money(sum.delivery)}`} />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-3xl bg-white p-5"><BarChart label={t("charts.salesPerDay")} data={daily.map((d) => ({ label: dayLabel(d.day, locale), value: d.total }))} format={money} /></section>
        <section className="rounded-3xl bg-white p-5"><BarChart label={t("charts.ordersPerDay")} data={daily.map((d) => ({ label: dayLabel(d.day, locale), value: d.orders }))} format={count} color="#8a4a78" /></section>
      </div>
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <section className="space-y-4 rounded-3xl bg-white p-6">
          <h2 className="text-xl font-bold">{t("sales.topProducts")}</h2>
          {top.length === 0 ? <p className="text-sm text-plum-500">{t("empty")}</p> : <HBars rows={top.map((p) => ({ label: locale === "ar" ? p.nameAr : p.nameEn, value: p.revenue, sub: t("sales.unitsSold", { n: p.qty }) }))} format={money} />}
          {permissions.includes("finance.view") && <Link href={`/admin/profit?range=${r.key}${r.key === "custom" ? `&from=${r.from}&to=${r.to}` : ""}`} className="inline-block text-sm font-semibold underline underline-offset-4">{t("sales.seeProfit")}</Link>}
        </section>
        <section className="space-y-3 rounded-3xl bg-white p-6">
          <div className="flex items-center justify-between"><h2 className="text-xl font-bold">{t("sales.latest")}</h2>{permissions.includes("orders.view") && <Link href="/admin/orders" className="text-sm font-semibold underline underline-offset-4">{t("sales.allOrders")}</Link>}</div>
          {recent.length === 0 ? <p className="text-sm text-plum-500">{t("empty")}</p> : (
            <ul className="divide-y divide-plum/10 text-sm">
              {recent.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div className="flex flex-wrap items-center gap-2">{permissions.includes("orders.view") ? <Link prefetch={false} href={`/admin/orders/${o.id}`} className="font-bold underline underline-offset-4" dir="ltr">{o.order_number}</Link> : <span className="font-bold" dir="ltr">{o.order_number}</span>}<StatusBadge value={o.status} kind="order" locale={locale} /></div>
                  <div className="text-end"><p className="font-semibold tabular-nums">{money(Number(o.total))}</p><p className="text-xs text-plum-500">{when(o.created_at)}</p></div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <p className="text-xs text-plum-500">{t("sales.definition")}</p>
    </>
  );
}
