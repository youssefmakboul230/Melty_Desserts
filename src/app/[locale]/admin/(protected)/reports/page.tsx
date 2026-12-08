import { getTranslations, setRequestLocale } from "next-intl/server";
import { BarChart, HBars, Kpi } from "@/components/admin/charts";
import { RangePicker } from "@/components/admin/range-picker";
import { Link } from "@/i18n/navigation";
import { parseRange, rangeQuery } from "@/lib/admin/range";
import { formatMoney } from "@/lib/store/money";
import { getProductReport, getSummary } from "@/server/admin-reports";
import { requireStaffPage } from "@/server/auth";
import { getBreakdown, getStockReport } from "@/server/business-reports";

export const dynamic = "force-dynamic";
const card = "space-y-4 rounded-3xl bg-white p-6 shadow-sm shadow-plum/5";

export default async function ReportsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ range?: string; from?: string; to?: string }> }) {
  const { locale } = await params; const sp = await searchParams;
  setRequestLocale(locale);
  const { permissions } = await requireStaffPage(locale, "reports.view");
  const t = await getTranslations({ locale, namespace: "Admin.business" });
  const ts = await getTranslations({ locale, namespace: "Status" });
  const r = parseRange(sp);
  const showStock = permissions.includes("inventory.view");
  const [sum, b, products, stock] = await Promise.all([getSummary(r), getBreakdown(r), getProductReport(r), showStock ? getStockReport() : Promise.resolve([])]);
  const lang = locale === "ar" ? "ar-EG" : "en-GB";
  const ar = locale === "ar";
  const money = (v: number) => formatMoney(v, locale as "en" | "ar");
  const count = (v: number) => new Intl.NumberFormat(lang).format(v);
  const month = (m: string) => new Intl.DateTimeFormat(lang, { month: "short", year: "2-digit", timeZone: "UTC" }).format(new Date(`${m}-01T00:00:00Z`));
  const low = stock.filter((s) => s.quantity <= s.threshold);
  const units = stock.reduce((n, s) => n + s.quantity, 0);
  const retail = stock.reduce((n, s) => n + s.quantity * s.price, 0);
  const costValue = permissions.includes("finance.view") ? stock.reduce((n, s) => n + s.quantity * (s.cost ?? 0), 0) : null;
  const exports = ["daily", "products", "payments", "delivery", "monthly", ...(permissions.includes("customers.view") ? ["customers"] : []), ...(showStock ? ["inventory"] : [])];
  const none = <p className="text-sm text-plum-500">{t("empty")}</p>;
  return (
    <>
      <div><h1 className="text-3xl font-bold">{t("title")}</h1><p className="text-plum-500">{t("lead")}</p></div>
      <RangePicker locale={locale} base="/admin/reports" range={r} />
      {permissions.includes("reports.export") && (
        <section className="flex flex-wrap items-center gap-2 rounded-3xl bg-white p-4 text-sm">
          <span className="font-bold">{t("export")}</span>
          {exports.map((x) => <a key={x} href={`/${locale}/admin/reports/export?type=${x}&${rangeQuery(r).slice(1)}`} className="rounded-full border border-plum/30 px-3 py-1.5 font-semibold transition hover:bg-plum hover:text-blush">{t(`exports.${x}`)}</a>)}
        </section>
      )}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label={t("sales")} value={money(sum.totalSales)} />
        <Kpi label={t("orders")} value={count(sum.orders)} hint={sum.orders ? `${t("average")}: ${money(sum.totalSales / sum.orders)}` : undefined} />
        <Kpi label={t("buyers")} value={count(b.customers.buyers)} hint={t("newReturning", { new: b.customers.new, returning: b.customers.returning })} />
        <Kpi label={t("returningShare")} value={b.customers.buyers ? `${Math.round((b.customers.returning / b.customers.buyers) * 100)}%` : "—"} hint={t("repeatN", { n: b.customers.repeat })} />
      </div>
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <section className={card}>
          {b.monthly.length === 0 ? <><h2 className="text-xl font-bold">{t("monthly")}</h2>{none}</> : <BarChart label={t("monthly")} data={b.monthly.map((m) => ({ label: month(m.month), value: Number(m.total) }))} format={money} />}
        </section>
        <section className={card}>
          <h2 className="text-xl font-bold">{t("bestSellers")}</h2>
          {products.length === 0 ? none : <HBars rows={[...products].sort((x, y) => y.qty - x.qty).slice(0, 8).map((p) => ({ label: ar ? p.nameAr : p.nameEn, value: p.qty, sub: money(p.revenue) }))} format={count} />}
        </section>
        <section className={card}>
          <h2 className="text-xl font-bold">{t("payments")}</h2>
          {b.payments.length === 0 ? none : <HBars rows={b.payments.map((p) => ({ label: ts(`method.${p.method}`), value: Number(p.total), sub: t("ordersN", { n: p.orders }) }))} format={money} />}
        </section>
        <section className={card}>
          <h2 className="text-xl font-bold">{t("statuses")}</h2>
          {b.statuses.length === 0 ? none : <HBars rows={b.statuses.map((s) => ({ label: ts(s.status), value: s.orders }))} format={count} />}
        </section>
        <section className={card}>
          <h2 className="text-xl font-bold">{t("cancelled")}</h2>
          {b.cancellations.length === 0 ? <p className="text-sm text-plum-500">{t("noCancelled")}</p> : <HBars rows={b.cancellations.map((c) => ({ label: (ar ? c.label_ar : c.label_en) ?? t("otherReason"), value: c.orders, sub: money(Number(c.total)) }))} format={count} />}
          <p className="text-sm text-plum-500">{t("refunded", { n: b.refunded.orders, amount: money(Number(b.refunded.total)) })}</p>
        </section>
        <section className={card}>
          <h2 className="text-xl font-bold">{t("delivery")}</h2>
          {b.delivery.length === 0 ? none : <HBars rows={b.delivery.map((z) => ({ label: z.zone, value: z.orders, sub: t("deliverySub", { fees: money(Number(z.fees)), free: z.free }) }))} format={count} />}
        </section>
        <section className={card}>
          <h2 className="text-xl font-bold">{t("codes")}</h2>
          {b.codes.length === 0 ? none : <HBars rows={b.codes.map((c) => ({ label: c.code, value: c.orders, sub: t("discountGiven", { amount: money(Number(c.discount)) }) }))} format={count} />}
        </section>
        <section className={card}>
          <h2 className="text-xl font-bold">{t("loyalty")}</h2>
          <dl className="space-y-1.5 text-sm">
            {([["earned", count(b.loyalty.earned)], ["redeemed", count(b.loyalty.redeemed)], ["adjusted", count(b.loyalty.adjusted)], ["discount", money(Number(b.loyalty.discount))], ["outstanding", count(b.loyalty.outstanding)]] as const).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3"><dt>{t(`points.${k}`)}</dt><dd className="font-semibold tabular-nums">{v}</dd></div>
            ))}
          </dl>
          {permissions.includes("loyalty.view") && <Link href="/admin/loyalty" className="inline-block text-sm font-semibold underline underline-offset-4">{t("openLoyalty")}</Link>}
        </section>
      </div>
      {showStock && (
        <section className={card}>
          <h2 className="text-xl font-bold">{t("stock")}</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Kpi label={t("units")} value={count(units)} />
            <Kpi label={t("retail")} value={money(retail)} />
            {costValue !== null && <Kpi label={t("costValue")} value={money(costValue)} hint={t("costHint")} />}
            <Kpi label={t("low")} value={count(low.length)} tone={low.length ? "bad" : undefined} />
          </div>
          {low.length > 0 && <ul className="divide-y divide-plum/10 text-sm">{low.slice(0, 20).map((s) => <li key={s.sku} className="flex justify-between gap-3 py-2"><span>{ar ? s.nameAr : s.nameEn} <span className="text-plum-500" dir="ltr">{s.sku}</span></span><span className="font-bold tabular-nums">{count(s.quantity)}</span></li>)}</ul>}
        </section>
      )}
      <p className="text-xs text-plum-500">{t("definition")}</p>
    </>
  );
}
