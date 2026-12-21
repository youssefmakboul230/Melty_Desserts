import { getTranslations, setRequestLocale } from "next-intl/server";
import { ErpFlash } from "@/components/admin/erp-flash";
import { Link } from "@/i18n/navigation";
import { formatMoney } from "@/lib/store/money";
import { CUSTOMER_PAGE, listCustomers } from "@/server/admin-catalog";
import { requireStaffPage } from "@/server/auth";

export const dynamic = "force-dynamic";

export default async function CustomersPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ q?: string; page?: string; ok?: string; err?: string }> }) {
  const { locale } = await params; const sp = await searchParams;
  setRequestLocale(locale);
  await requireStaffPage(locale, "customers.view");
  const t = await getTranslations({ locale, namespace: "Admin.customers" });
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);
  const { rows, total } = await listCustomers(sp.q ?? "", page);
  const pages = Math.max(1, Math.ceil(total / CUSTOMER_PAGE));
  const when = (iso: string) => new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", { dateStyle: "medium", timeZone: "Africa/Cairo" }).format(new Date(iso));
  const qs = (p: number) => `/admin/customers?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), page: String(p) })}`;
  return (
    <>
      <div><h1 className="text-3xl font-bold">{t("title")}</h1><p className="text-plum-500">{t("lead")}</p></div>
      <ErpFlash ok={sp.ok} err={sp.err} />
      <form className="flex flex-wrap gap-2" role="search">
        <input name="q" defaultValue={sp.q ?? ""} placeholder={t("search")} aria-label={t("search")} className="min-w-56 flex-1 rounded-full border border-plum/20 bg-white px-4 py-2.5 text-sm" />
        <button className="rounded-full border-2 border-plum px-5 py-2 text-sm font-semibold">{t("filter")}</button>
      </form>
      <p className="text-sm text-plum-500">{t("count", { n: total })}</p>
      {rows.length === 0 ? <p className="rounded-2xl bg-white p-8 text-center text-plum-500">{t("none")}</p> : (
        <ul className="space-y-3">
          {rows.map((c) => (
            <li key={c.id}>
              <Link prefetch={false} href={`/admin/customers/${c.id}`} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-4 transition hover:shadow-md">
                <div className="min-w-0"><p className="font-bold">{c.name}</p><p className="text-sm text-plum-500" dir="ltr">{c.phone}{c.email ? ` · ${c.email}` : ""}</p></div>
                <div className="text-end text-sm"><p className="font-semibold tabular-nums">{formatMoney(c.spent, locale as "en" | "ar")}</p><p className="text-xs text-plum-500">{t("ordersCount", { n: c.orders })}{c.last ? ` · ${t("lastOrder")} ${when(c.last)}` : ""}</p></div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {pages > 1 && (
        <nav className="flex items-center justify-between text-sm" aria-label={t("page")}>
          {page > 1 ? <Link href={qs(page - 1)} className="rounded-full border border-plum px-4 py-2 font-semibold">{t("prev")}</Link> : <span />}
          <span>{page} / {pages}</span>
          {page < pages ? <Link href={qs(page + 1)} className="rounded-full border border-plum px-4 py-2 font-semibold">{t("next")}</Link> : <span />}
        </nav>
      )}
    </>
  );
}
