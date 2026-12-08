import { getTranslations, setRequestLocale } from "next-intl/server";
import { ConfirmButton } from "@/components/admin/confirm-button";
import { HBars } from "@/components/admin/charts";
import { ErpFlash } from "@/components/admin/erp-flash";
import { RangePicker } from "@/components/admin/range-picker";
import { parseRange } from "@/lib/admin/range";
import { formatMoney } from "@/lib/store/money";
import { EXPENSE_CATEGORIES, listExpenses } from "@/server/admin-reports";
import { requireStaffPage } from "@/server/auth";
import { addExpenseAction, deleteExpenseAction } from "@/server/finance-actions";
import { cairoToday } from "@/lib/admin/range";

export const dynamic = "force-dynamic";
const input = "w-full rounded-2xl border border-plum/20 bg-white px-4 py-3 text-base";

export default async function ExpensesPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ range?: string; from?: string; to?: string; ok?: string; err?: string }> }) {
  const { locale } = await params; const sp = await searchParams;
  setRequestLocale(locale);
  const { permissions } = await requireStaffPage(locale, "finance.view");
  const t = await getTranslations({ locale, namespace: "Admin.expenses" });
  const r = parseRange(sp);
  const rows = await listExpenses(r);
  const money = (v: number) => formatMoney(v, locale as "en" | "ar");
  const total = rows.reduce((n, e) => n + e.amount, 0);
  const byCat = EXPENSE_CATEGORIES.map((c) => ({ label: t(`categories.${c}`), value: rows.filter((e) => e.category === c).reduce((n, e) => n + e.amount, 0) })).filter((x) => x.value > 0).sort((a, b) => b.value - a.value);
  const canManage = permissions.includes("finance.manage");
  const day = (iso: string) => new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
  return (
    <>
      <div><h1 className="text-3xl font-bold">{t("title")}</h1><p className="text-plum-500">{t("lead")}</p></div>
      <ErpFlash ok={sp.ok} err={sp.err} />
      <RangePicker locale={locale} base="/admin/expenses" range={r} />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section className="space-y-4 rounded-3xl bg-white p-6">
          <div className="flex items-baseline justify-between gap-3"><h2 className="text-xl font-bold">{t("list")}</h2><p className="text-lg font-bold tabular-nums">{money(total)}</p></div>
          {rows.length === 0 ? <p className="text-sm text-plum-500">{t("none")}</p> : (
            <ul className="divide-y divide-plum/10 text-sm">
              {rows.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0"><p className="font-semibold">{t(`categories.${e.category as "ADS"}`)}{e.note ? <span className="font-normal text-plum-500"> · {e.note}</span> : null}</p><p className="text-xs text-plum-500">{day(e.spentOn)}</p></div>
                  <div className="flex items-center gap-3"><span className="font-bold tabular-nums">{money(e.amount)}</span>
                    {canManage && <form action={deleteExpenseAction}><input type="hidden" name="locale" value={locale} /><input type="hidden" name="id" value={e.id} /><ConfirmButton message={t("confirmDelete")} className="rounded-full border border-red-300 px-3 py-1 text-xs font-semibold text-red-800 hover:bg-red-50">{t("delete")}</ConfirmButton></form>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
        <div className="space-y-6">
          {canManage && (
            <form action={addExpenseAction} className="space-y-3 rounded-3xl bg-white p-6">
              <input type="hidden" name="locale" value={locale} />
              <h2 className="text-lg font-bold">{t("add")}</h2>
              <label className="flex flex-col gap-1.5 text-sm font-medium">{t("date")}<input type="date" name="spent_on" defaultValue={cairoToday()} required className={input} /></label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">{t("category")}<select name="category" className={input}>{EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{t(`categories.${c}`)}</option>)}</select></label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">{t("amount")} ({t("egp")})<input name="amount" type="number" step="0.01" min="0.01" required inputMode="decimal" className={input} /></label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">{t("note")}<input name="note" maxLength={300} placeholder={t("noteHint")} className={input} /></label>
              <button className="rounded-full bg-plum px-6 py-3 text-sm font-semibold text-blush">{t("save")}</button>
            </form>
          )}
          <section className="space-y-4 rounded-3xl bg-white p-6"><h2 className="text-lg font-bold">{t("byCategory")}</h2>{byCat.length ? <HBars rows={byCat} format={money} /> : <p className="text-sm text-plum-500">{t("none")}</p>}</section>
        </div>
      </div>
    </>
  );
}
