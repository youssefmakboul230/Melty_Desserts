import { getTranslations, setRequestLocale } from "next-intl/server";
import { StatusBadge } from "@/components/admin/status-badge";
import { Link } from "@/i18n/navigation";
import { PAGE_SIZE, parseFilters, PAY_STATUSES, SOURCES } from "@/lib/admin/order-filters";
import { ORDER_STATUSES, PAYMENT_METHODS } from "@/lib/order-status";
import { formatMoney } from "@/lib/store/money";
import { listOrders } from "@/server/admin-data";
import { requireStaffPage } from "@/server/auth";

export const dynamic = "force-dynamic";

export default async function OrdersPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { permissions } = await requireStaffPage(locale, "orders.view");
  const f = parseFilters(await searchParams);
  const t = await getTranslations({ locale, namespace: "Admin.orders" });
  const ts = await getTranslations({ locale, namespace: "Status" });
  const { rows, total } = await listOrders(f);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const qs = (over: Record<string, string | number>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...f, ...over })) if (v !== "" && v !== 0 && !(k === "page" && v === 1)) u.set(k, String(v));
    return u.toString();
  };
  const field = "w-full rounded-xl border border-plum/20 bg-white px-3 py-2 text-sm";
  const date = (iso: string) => new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" }).format(new Date(iso));
  const sel = (name: string, value: string, all: string, opts: readonly string[], label: (o: string) => string) => (
    <select name={name} defaultValue={value} className={field} aria-label={all}><option value="">{all}</option>{opts.map((o) => <option key={o} value={o}>{label(o)}</option>)}</select>
  );
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">{t("title")} <span className="text-base font-normal text-plum-500">· {t("count", { n: total })}</span></h1>
        {permissions.includes("orders.create") && <Link href="/admin/orders/new" className="ms-auto rounded-full bg-plum px-5 py-2 text-sm font-semibold text-blush">+ {(await getTranslations({ locale, namespace: "Admin.newOrder" }))("title")}</Link>}
        {permissions.includes("orders.export") && <a href={`/${locale}/admin/orders/export?${qs({ page: 1 })}`} className="rounded-full border border-plum px-4 py-2 text-sm font-semibold transition hover:bg-plum hover:text-blush">{t("export")}</a>}
      </div>
      <form method="get" className="grid grid-cols-1 gap-3 rounded-2xl bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
        <input name="q" defaultValue={f.q} placeholder={t("searchPlaceholder")} aria-label={t("search")} className={`${field} lg:col-span-2`} />
        {sel("status", f.status, t("allStatuses"), ORDER_STATUSES, (o) => ts(o))}
        {sel("method", f.method, t("allMethods"), PAYMENT_METHODS, (o) => ts(`method.${o}`))}
        {sel("pay", f.pay, t("allPayStatuses"), PAY_STATUSES, (o) => ts(`pay.${o}`))}
        {sel("source", f.source, t("allSources"), SOURCES, (o) => t(`sources.${o}`))}
        <label className="flex items-center gap-2 text-sm">{t("from")}<input type="date" name="from" defaultValue={f.from} className={field} /></label>
        <label className="flex items-center gap-2 text-sm">{t("to")}<input type="date" name="to" defaultValue={f.to} className={field} /></label>
        <div className="flex gap-2 lg:col-span-4"><button className="rounded-full bg-plum px-5 py-2 text-sm font-semibold text-blush">{t("filter")}</button><Link href="/admin/orders" className="rounded-full border border-plum/30 px-5 py-2 text-sm">{t("reset")}</Link></div>
      </form>
      {rows.length === 0 ? <p className="rounded-2xl bg-white p-8 text-center text-plum-500">{t("none")}</p> : (
        <div className="overflow-x-auto rounded-2xl bg-white">
          <table className="w-full min-w-[56rem] text-sm">
            <thead className="border-b border-plum/10 text-start text-plum-500"><tr>{["number", "customer", "phone", "date", "status", "total"].map((c) => <th key={c} className="px-4 py-3 text-start font-semibold">{t(c)}</th>)}<th className="px-4 py-3 text-start font-semibold">{t("method")}</th><th className="px-4 py-3 text-start font-semibold">{t("source")}</th></tr></thead>
            <tbody className="divide-y divide-plum/5">
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-blush/20">
                  <td className="px-4 py-3 font-semibold"><Link prefetch={false} href={`/admin/orders/${r.id}`} className="underline underline-offset-4" dir="ltr">{r.order_number}</Link></td>
                  <td className="px-4 py-3">{r.customer_name}</td><td className="px-4 py-3" dir="ltr">{r.phone}</td><td className="whitespace-nowrap px-4 py-3">{date(r.created_at)}</td>
                  <td className="px-4 py-3"><div className="flex flex-wrap gap-1"><StatusBadge value={r.status} kind="order" locale={locale} /><StatusBadge value={r.payment_status} kind="pay" locale={locale} /></div></td>
                  <td className="px-4 py-3 tabular-nums">{formatMoney(r.total, locale)}</td><td className="px-4 py-3"><StatusBadge value={r.payment_method} kind="method" locale={locale} /></td><td className="px-4 py-3">{t(`sources.${r.source}`)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <nav className="flex items-center justify-between text-sm" aria-label="pagination">
        {f.page > 1 ? <Link href={`/admin/orders?${qs({ page: f.page - 1 })}`} className="rounded-full border border-plum/30 px-4 py-2">← {t("prev")}</Link> : <span />}
        <span>{t("page", { page: f.page, pages })}</span>
        {f.page < pages ? <Link href={`/admin/orders?${qs({ page: f.page + 1 })}`} className="rounded-full border border-plum/30 px-4 py-2">{t("next")} →</Link> : <span />}
      </nav>
    </>
  );
}
