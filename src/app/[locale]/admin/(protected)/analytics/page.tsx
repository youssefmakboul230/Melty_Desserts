import { getTranslations, setRequestLocale } from "next-intl/server";
import { BarChart, Kpi } from "@/components/admin/charts";
import { ErpFlash } from "@/components/admin/erp-flash";
import { RangePicker } from "@/components/admin/range-picker";
import { Link } from "@/i18n/navigation";
import { overview, SEGMENTS, SORTS, sortStats, type Segment, type SortKey } from "@/lib/analytics";
import { parseRange } from "@/lib/admin/range";
import { formatMoney } from "@/lib/store/money";
import { getCustomerStats, getPurchaseTiming, getSegmentRules } from "@/server/analytics";
import { saveSegmentRulesAction } from "@/server/analytics-actions";
import { requireStaffPage } from "@/server/auth";

export const dynamic = "force-dynamic";
const card = "space-y-4 rounded-3xl bg-white p-6 shadow-sm shadow-plum/5";
const input = "w-full rounded-2xl border border-plum/20 bg-white px-4 py-3 text-base";
const SHOWN = 100;

type Search = { range?: string; from?: string; to?: string; segment?: string; sort?: string; dir?: string; ok?: string; err?: string };

export default async function AnalyticsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Search> }) {
  const { locale } = await params; const sp = await searchParams;
  setRequestLocale(locale);
  const { permissions } = await requireStaffPage(locale, "analytics.view");
  const t = await getTranslations({ locale, namespace: "Admin.analytics" });
  const r = parseRange(sp);
  const segment = (SEGMENTS as readonly string[]).includes(sp.segment ?? "") ? (sp.segment as Segment) : null;
  const sort = (SORTS as readonly string[]).includes(sp.sort ?? "") ? (sp.sort as SortKey) : "spent";
  const dir = sp.dir === "asc" ? "asc" : "desc";
  const [all, timing, rules] = await Promise.all([getCustomerStats(), getPurchaseTiming(r), getSegmentRules()]);
  const o = overview(all);
  const rows = sortStats(segment ? all.filter((c) => c.segments.includes(segment)) : all, sort, dir);
  const lang = locale === "ar" ? "ar-EG" : "en-GB";
  const money = (v: number) => formatMoney(v, locale as "en" | "ar");
  const count = (v: number, digits = 0) => new Intl.NumberFormat(lang, { maximumFractionDigits: digits }).format(v);
  const day = (iso: string) => new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeZone: "Africa/Cairo" }).format(new Date(iso));
  const weekday = (d: number) => new Intl.DateTimeFormat(lang, { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2026, 11, 6 + d)));
  const month = (m: string) => new Intl.DateTimeFormat(lang, { month: "short", year: "2-digit", timeZone: "UTC" }).format(new Date(`${m}-01T00:00:00Z`));
  const query = (extra: Record<string, string>) => `/admin/analytics?${new URLSearchParams({ range: r.key, ...(r.key === "custom" ? { from: r.from, to: r.to } : {}), ...(segment ? { segment } : {}), sort, dir, ...extra })}`;
  const exportHref = `/${locale}/admin/analytics/export?${new URLSearchParams({ ...(segment ? { segment } : {}), sort, dir })}`;
  const canOpen = permissions.includes("customers.view");
  const fields = ["new_days", "frequent_orders", "frequent_days", "high_spend", "vip_orders", "vip_spend", "at_risk_days", "inactive_days"] as const;
  return (
    <>
      <div><h1 className="text-3xl font-bold">{t("title")}</h1><p className="text-plum-500">{t("lead")}</p></div>
      <ErpFlash ok={sp.ok} err={sp.err} />
      {o.customers < 10 && <p className="rounded-2xl bg-amber-50 px-4 py-3 text-sm">{t("little", { n: o.customers })}</p>}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label={t("customers")} value={count(o.customers)} />
        <Kpi label={t("repeatRate")} value={o.repeatRate === null ? "—" : `${count(o.repeatRate * 100)}%`} hint={t("returningN", { n: o.returning })} />
        <Kpi label={t("lifetime")} value={o.averageValue === null ? "—" : money(o.averageValue)} hint={t("lifetimeHint")} />
        <Kpi label={t("gap")} value={o.averageGap === null ? "—" : o.averageGap < 1 ? t("underDay") : t("days", { n: Math.round(o.averageGap) })} hint={o.averageGap === null ? t("needRepeat") : undefined} />
      </div>

      <section className={card}>
        <h2 className="text-xl font-bold">{t("segments")}</h2>
        <div className="flex flex-wrap gap-2">
          <Link href={`/admin/analytics?${new URLSearchParams({ sort, dir })}`} aria-current={segment ? undefined : "page"} className={`rounded-full px-4 py-2 text-sm font-semibold ${segment ? "border border-plum/25" : "bg-plum text-blush"}`}>{t("everyone")} · {count(o.customers)}</Link>
          {SEGMENTS.map((s) => <Link key={s} href={query({ segment: s })} aria-current={segment === s ? "page" : undefined} className={`rounded-full px-4 py-2 text-sm font-semibold ${segment === s ? "bg-plum text-blush" : "border border-plum/25"}`}>{t(`segment.${s}`)} · {count(o.segments[s])}</Link>)}
        </div>
        {segment && <p className="text-sm text-plum-500">{t(`rule.${segment}`, rules)}</p>}
      </section>

      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-bold">{t("leaderboard")}</h2>
          {permissions.includes("reports.export") && <a href={exportHref} className="rounded-full border-2 border-plum px-5 py-2 text-sm font-semibold">{t("export")}</a>}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-semibold">{t("sortBy")}</span>
          {SORTS.map((s) => <Link key={s} href={query({ sort: s, dir: sort === s && dir === "desc" ? "asc" : "desc" })} className={`rounded-full px-3 py-1.5 ${sort === s ? "bg-plum text-blush" : "bg-cream"}`}>{t(`sort.${s}`)}{sort === s ? (dir === "desc" ? " ↓" : " ↑") : ""}</Link>)}
        </div>
        {rows.length === 0 ? <p className="text-sm text-plum-500">{t("empty")}</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[46rem] text-sm">
              <thead><tr className="border-b border-plum/15 text-plum-500">{["customer", "orders", "spent", "average", "value", "perMonth", "first", "last"].map((h) => <th key={h} className="px-2 py-2 text-start font-semibold">{t(`col.${h}`)}</th>)}</tr></thead>
              <tbody>
                {rows.slice(0, SHOWN).map((c) => (
                  <tr key={c.id} className="border-b border-plum/10">
                    <td className="px-2 py-2">{canOpen ? <Link prefetch={false} href={`/admin/customers/${c.id}`} className="font-semibold underline underline-offset-4">{c.name}</Link> : <span className="font-semibold">{c.name}</span>}<span className="block text-xs text-plum-500" dir="ltr">{c.phone}</span></td>
                    <td className="px-2 py-2 tabular-nums">{count(c.orders)}</td>
                    <td className="px-2 py-2 tabular-nums">{money(c.spent)}</td>
                    <td className="px-2 py-2 tabular-nums">{money(c.average)}</td>
                    <td className="px-2 py-2 tabular-nums">{money(c.lifetimeValue)}</td>
                    <td className="px-2 py-2 tabular-nums">{c.perMonth === null ? "—" : count(c.perMonth, 1)}</td>
                    <td className="px-2 py-2">{day(c.first)}</td>
                    <td className="px-2 py-2">{day(c.last)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length > SHOWN && <p className="pt-2 text-xs text-plum-500">{t("shown", { shown: SHOWN, total: rows.length })}</p>}
          </div>
        )}
      </section>

      <h2 className="text-xl font-bold">{t("timing")}</h2>
      <RangePicker locale={locale} base="/admin/analytics" range={r} />
      {timing.orders === 0 ? <p className="text-sm text-plum-500">{t("noOrders")}</p> : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className={card}><BarChart label={t("byDay")} data={Array.from({ length: 7 }, (_, d) => ({ label: weekday((d + 6) % 7), value: timing.weekdays.find((w) => w.day === (d + 6) % 7)?.orders ?? 0 }))} format={(v) => count(v)} /></section>
          <section className={card}><BarChart label={t("byHour")} data={Array.from({ length: 24 }, (_, h) => ({ label: `${h}:00`, value: timing.hours.find((x) => x.hour === h)?.orders ?? 0 }))} format={(v) => count(v)} color="#8a4a78" /></section>
        </div>
      )}
      <section className={card}>
        {timing.months.length > 0 && <div className="max-w-2xl"><BarChart label={t("byMonth")} data={timing.months.map((m) => ({ label: month(m.month), value: m.orders }))} format={(v) => count(v)} /></div>}
        <p className="text-sm text-plum-500">{timing.history_days >= 365 ? t("seasonal") : t("notSeasonal", { days: timing.history_days })}</p>
      </section>

      {permissions.includes("settings.manage") && (
        <details className={card}>
          <summary className="cursor-pointer text-xl font-bold">{t("rulesTitle")}</summary>
          <form action={saveSegmentRulesAction} className="space-y-4">
            <input type="hidden" name="locale" value={locale} />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {fields.map((k) => <label key={k} className="flex flex-col gap-1.5 text-sm font-medium">{t(`field.${k}`)}<input name={k} type="number" min={1} required defaultValue={rules[k]} className={input} /></label>)}
            </div>
            <button className="rounded-full bg-plum px-6 py-3 text-sm font-semibold text-blush">{t("saveRules")}</button>
          </form>
        </details>
      )}
      <p className="text-xs text-plum-500">{t("method")}</p>
    </>
  );
}
