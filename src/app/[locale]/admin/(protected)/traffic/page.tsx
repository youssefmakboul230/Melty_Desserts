import { getTranslations, setRequestLocale } from "next-intl/server";
import { AutoRefresh } from "@/components/admin/auto-refresh";
import { BarChart, HBars, Kpi } from "@/components/admin/charts";
import { RangePicker } from "@/components/admin/range-picker";
import { parseRange } from "@/lib/admin/range";
import { formatMoney } from "@/lib/store/money";
import { requireStaffPage } from "@/server/auth";
import { getLive, getTraffic } from "@/server/site-traffic";

export const dynamic = "force-dynamic";
const card = "space-y-4 rounded-3xl bg-white p-6 shadow-sm shadow-plum/5";
const th = "px-3 py-2 text-start text-xs font-semibold uppercase tracking-wide text-plum-500";
const td = "px-3 py-2 tabular-nums";

function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr>{head.map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-plum/10">
          {rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={`${td} ${j === 0 ? "max-w-[18rem] break-words font-medium" : ""}`}>{c}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}

export default async function TrafficPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ range?: string; from?: string; to?: string }> }) {
  const { locale } = await params; const sp = await searchParams;
  setRequestLocale(locale);
  await requireStaffPage(locale, "analytics.view");
  const t = await getTranslations({ locale, namespace: "Admin.traffic" });
  const r = parseRange(sp);
  const [d, live] = await Promise.all([getTraffic(r), getLive()]);
  const lang = locale === "ar" ? "ar-EG" : "en-GB";
  const n = (v: number, digits = 0) => new Intl.NumberFormat(lang, { maximumFractionDigits: digits }).format(v);
  const pct = (a: number, b: number) => (b > 0 ? `${n((a / b) * 100, 1)}%` : "—");
  const money = (v: number) => formatMoney(v, locale as "en" | "ar");
  const day = (iso: string) => new Intl.DateTimeFormat(lang, { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
  const time = (iso: string) => new Intl.DateTimeFormat(lang, { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Cairo" }).format(new Date(iso));
  const src = (s: string) => (s === "direct" ? t("direct") : s);
  const device = (x: string) => (["mobile", "tablet", "desktop"].includes(x) ? t(x as "mobile") : x);
  const evName = (e: string) => (t.has(`events.${e}`) ? t(`events.${e}` as "events.page_view") : e);

  return (
    <>
      <AutoRefresh seconds={30} />
      <div><h1 className="text-3xl font-bold">{t("title")}</h1><p className="text-plum-500">{t("lead")}</p></div>
      {!d && <p role="status" className="rounded-2xl bg-amber-50 px-4 py-3 text-sm">{t("setup")}</p>}

      {live && (
        <section className={card} aria-labelledby="tr-live">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <div><p className="flex items-center gap-2 text-4xl font-bold tabular-nums"><span aria-hidden className="inline-block size-3 animate-pulse rounded-full bg-green-600" />{n(live.active)}</p><h2 id="tr-live" className="text-sm font-semibold">{t("live")} <span className="font-normal text-plum-500">· {t("liveHint")}</span></h2></div>
            {live.pages.length > 0 && <p className="text-sm text-plum-500">{t("livePages")}: {live.pages.map((p) => `${p.path} (${n(p.n)})`).join(" · ")}</p>}
          </div>
          {live.recent.length > 0 && (
            <details>
              <summary className="cursor-pointer text-sm font-semibold">{t("recent")}</summary>
              <ul className="mt-2 space-y-1 text-sm">
                {live.recent.map((e, i) => <li key={i} className="flex flex-wrap gap-x-3 text-plum-500"><span className="tabular-nums">{time(e.at)}</span><span className="font-medium text-plum">{evName(e.event)}</span><span>{e.product ?? e.path ?? ""}</span><span>{[e.device && device(e.device), e.country].filter(Boolean).join(" · ")}</span></li>)}
              </ul>
            </details>
          )}
        </section>
      )}

      <RangePicker locale={locale} base="/admin/traffic" range={r} />

      {d && d.totals.sessions === 0 && <p className="rounded-2xl bg-white px-4 py-6 text-center text-plum-500">{t("empty")}</p>}
      {d && d.totals.sessions > 0 && (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Kpi label={t("visitors")} value={n(d.totals.visitors)} hint={`${t("newV")} ${n(d.totals.new_visitors)} · ${t("retV")} ${n(d.totals.returning_visitors)}`} />
            <Kpi label={t("sessions")} value={n(d.totals.sessions)} />
            <Kpi label={t("pageviews")} value={n(d.totals.pageviews)} hint={`${t("perVisit")}: ${n(d.totals.pageviews / d.totals.sessions, 1)}`} />
            <Kpi label={t("bounce")} value={pct(d.totals.bounces, d.totals.sessions)} />
            <Kpi label={t("orders")} value={n(d.totals.orders)} />
            <Kpi label={t("revenue")} value={money(Number(d.totals.revenue))} />
            <Kpi label={t("conv")} value={pct(d.funnel.order_placed, d.funnel.sessions)} />
          </div>

          <section className={card}>
            <BarChart label={t("daily")} data={d.daily.map((x) => ({ label: day(x.day), value: x.visitors }))} format={(v) => n(v)} />
          </section>

          <section className={card} aria-labelledby="tr-funnel">
            <h2 id="tr-funnel" className="text-xl font-bold">{t("funnel")}</h2>
            <HBars format={(v) => n(v)} rows={[
              { label: t("fSessions"), value: d.funnel.sessions },
              { label: t("fView"), value: d.funnel.product_view, sub: pct(d.funnel.product_view, d.funnel.sessions) },
              { label: t("fCart"), value: d.funnel.add_to_cart, sub: pct(d.funnel.add_to_cart, d.funnel.sessions) },
              { label: t("fCheckout"), value: d.funnel.begin_checkout, sub: pct(d.funnel.begin_checkout, d.funnel.sessions) },
              { label: t("fOrder"), value: d.funnel.order_placed, sub: pct(d.funnel.order_placed, d.funnel.sessions) },
            ]} />
          </section>

          <section className={card} aria-labelledby="tr-src">
            <h2 id="tr-src" className="text-xl font-bold">{t("sources")} <span className="text-sm font-normal text-plum-500">· {t("lastTouch")}</span></h2>
            <Table head={[t("source"), t("medium"), t("sessions"), t("visitors"), t("carts"), t("checkouts"), t("orders"), t("revenue")]}
              rows={d.sources.map((s) => [src(s.source), s.medium, n(s.sessions), n(s.visitors), n(s.carts), n(s.checkouts), n(s.orders), money(Number(s.revenue))])} />
            <h3 className="pt-2 text-sm font-semibold">{t("firstTouch")}</h3>
            <Table head={[t("source"), t("medium"), t("visitors")]} rows={d.first_touch.map((s) => [src(s.source), s.medium, n(s.visitors)])} />
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            {d.campaigns.length > 0 && <section className={card}><h2 className="text-xl font-bold">{t("campaigns")}</h2><Table head={[t("campaign"), t("sessions"), t("orders")]} rows={d.campaigns.map((c) => [c.campaign, n(c.sessions), n(c.orders)])} /></section>}
            {d.referrers.length > 0 && <section className={card}><h2 className="text-xl font-bold">{t("referrers")}</h2><Table head={[t("source"), t("sessions")]} rows={d.referrers.map((c) => [c.host, n(c.sessions)])} /></section>}
          </div>

          <section className={card}>
            <h2 className="text-xl font-bold">{t("products")}</h2>
            {d.products.length === 0 ? <p className="text-plum-500">{t("none")}</p> :
              <Table head={[t("product"), t("views"), t("carts"), t("removed"), "%"]} rows={d.products.map((p) => [p.product, n(p.views), n(p.carts), n(p.removed), pct(p.carts, p.views)])} />}
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <section className={card}><h2 className="text-xl font-bold">{t("pages")}</h2><Table head={[t("path"), t("views"), t("visitors")]} rows={d.pages.map((p) => [p.path, n(p.views), n(p.visitors)])} /></section>
            {d.searches.length > 0 && <section className={card}><h2 className="text-xl font-bold">{t("searches")}</h2><Table head={[t("path"), "#"]} rows={d.searches.map((s) => [s.term, n(s.n)])} /></section>}
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <section className={card}><h2 className="text-xl font-bold">{t("devices")}</h2><Table head={[t("devices"), t("sessions")]} rows={d.devices.map((x) => [device(x.device), n(x.sessions)])} /></section>
            <section className={card}><h2 className="text-xl font-bold">{t("countries")}</h2><Table head={[t("countries"), t("sessions")]} rows={d.countries.map((x) => [x.country, n(x.sessions)])} /></section>
            <section className={card}><h2 className="text-xl font-bold">{t("retention")}</h2>
              <Table head={["", t("visitors")]} rows={[[t("once"), n(d.visit_counts.once)], [t("twice"), n(d.visit_counts.twice)], [t("threePlus"), n(d.visit_counts.three_plus)]]} />
            </section>
          </div>
        </>
      )}
    </>
  );
}
