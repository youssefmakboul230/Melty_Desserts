import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CustomerInsights } from "@/components/admin/customer-insights";
import { CustomerLoyalty } from "@/components/admin/customer-loyalty";
import { ErpFlash } from "@/components/admin/erp-flash";
import { StatusBadge } from "@/components/admin/status-badge";
import { Link } from "@/i18n/navigation";
import { formatMoney } from "@/lib/store/money";
import { getCustomer } from "@/server/admin-catalog";
import { requireStaffPage } from "@/server/auth";
import { addCustomerNoteAction, saveCustomerAction } from "@/server/erp-actions";

export const dynamic = "force-dynamic";
const input = "w-full rounded-2xl border border-plum/20 bg-white px-4 py-3 text-base";
const card = "space-y-4 rounded-3xl bg-white p-6 shadow-sm shadow-plum/5";

export default async function CustomerPage({ params, searchParams }: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { locale, id } = await params; const sp = await searchParams;
  setRequestLocale(locale);
  const { permissions } = await requireStaffPage(locale, "customers.view");
  const t = await getTranslations({ locale, namespace: "Admin.customers" });
  const d = await getCustomer(id);
  if (!d) notFound();
  const c = d.customer; const canManage = permissions.includes("customers.manage");
  const live = d.orders.filter((o) => o.status !== "CANCELLED" && o.payment_status !== "REFUNDED");
  const spent = live.reduce((n, o) => n + Number(o.total), 0);
  const when = (iso: string) => new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" }).format(new Date(iso));
  const money = (n: number) => formatMoney(n, locale as "en" | "ar");
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="text-3xl font-bold">{c.full_name}</h1><p className="text-plum-500" dir="ltr">{c.phone}</p></div>
        <Link href="/admin/customers" className="rounded-full border-2 border-plum px-5 py-2 text-sm font-semibold">{t("all")}</Link>
      </div>
      <ErpFlash ok={sp.ok} err={sp.err} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl bg-white p-5"><p className="text-3xl font-bold tabular-nums">{live.length}</p><p className="text-sm text-plum-500">{t("statOrders")}</p></div>
        <div className="rounded-2xl bg-white p-5"><p className="text-3xl font-bold tabular-nums">{money(spent)}</p><p className="text-sm text-plum-500">{t("statSpent")}</p></div>
        <div className="rounded-2xl bg-white p-5"><p className="text-3xl font-bold tabular-nums">{live.length ? money(spent / live.length) : "—"}</p><p className="text-sm text-plum-500">{t("statAverage")}</p></div>
      </div>
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <form action={saveCustomerAction} className={card}>
          <input type="hidden" name="locale" value={locale} /><input type="hidden" name="id" value={c.id} />
          <h2 className="text-xl font-bold">{t("details")}</h2>
          <fieldset disabled={!canManage} className="space-y-3">
            <label className="flex flex-col gap-1.5 text-sm font-medium">{t("name")}<input name="name" defaultValue={c.full_name} required maxLength={160} className={input} /></label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">{t("phone")}<input name="phone" defaultValue={c.phone} required maxLength={20} dir="ltr" className={`${input} text-start`} /></label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">{t("whatsapp")}<input name="whatsapp" defaultValue={c.whatsapp_number ?? ""} maxLength={20} dir="ltr" className={`${input} text-start`} /></label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">{t("email")}<input name="email" type="email" defaultValue={c.email ?? ""} maxLength={200} dir="ltr" className={`${input} text-start`} /></label>
          </fieldset>
          {canManage && <button className="rounded-full bg-plum px-6 py-3 text-sm font-semibold text-blush">{t("save")}</button>}
          <p className="text-xs text-plum-500">{t("since")} {when(c.created_at)}</p>
        </form>
        <div className="space-y-6">
          <section className={card}>
            <h2 className="text-xl font-bold">{t("notes")}</h2>
            {canManage && (
              <form action={addCustomerNoteAction} className="space-y-2"><input type="hidden" name="locale" value={locale} /><input type="hidden" name="id" value={c.id} />
                <textarea name="note" required rows={2} maxLength={1000} placeholder={t("noteHint")} aria-label={t("addNote")} className={input} /><button className="rounded-full border-2 border-plum px-5 py-2 text-sm font-semibold">{t("addNote")}</button></form>
            )}
            {d.notes.length === 0 ? <p className="text-sm text-plum-500">{t("noNotes")}</p> : (
              <ul className="space-y-2 text-sm">{d.notes.map((n) => <li key={n.id} className="rounded-2xl bg-cream p-3"><p>{n.note}</p><p className="mt-1 text-xs text-plum-500">{d.people[n.created_by] ?? ""} · {when(n.created_at)}</p></li>)}</ul>
            )}
          </section>
          <section className={card}>
            <h2 className="text-xl font-bold">{t("addresses")}</h2>
            {d.addresses.length === 0 ? <p className="text-sm text-plum-500">{t("noAddresses")}</p> : <ul className="space-y-2 text-sm">{d.addresses.map((a) => <li key={a.id} className="rounded-2xl bg-cream p-3">{a.address_line}{a.details ? ` · ${a.details}` : ""}</li>)}</ul>}
          </section>
        </div>
      </div>
      {permissions.includes("analytics.view") && <CustomerInsights locale={locale} customerId={c.id} />}
      {permissions.includes("loyalty.view") && <CustomerLoyalty locale={locale} customerId={c.id} canManage={permissions.includes("loyalty.manage")} />}
      <section className={card}>
        <h2 className="text-xl font-bold">{t("orders")}</h2>
        {d.orders.length === 0 ? <p className="text-sm text-plum-500">{t("noOrders")}</p> : (
          <ul className="divide-y divide-plum/10">
            {d.orders.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-2"><Link prefetch={false} href={`/admin/orders/${o.id}`} className="font-bold underline underline-offset-4" dir="ltr">{o.order_number}</Link><StatusBadge value={o.status} kind="order" locale={locale} /><StatusBadge value={o.payment_status} kind="pay" locale={locale} /></div>
                <div className="text-end"><p className="font-semibold tabular-nums">{money(Number(o.total))}</p><p className="text-xs text-plum-500">{when(o.created_at)}</p></div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
