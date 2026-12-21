import { getTranslations, setRequestLocale } from "next-intl/server";
import { Kpi } from "@/components/admin/charts";
import { ErpFlash } from "@/components/admin/erp-flash";
import { Link } from "@/i18n/navigation";
import { formatMoney } from "@/lib/store/money";
import { requireStaffPage } from "@/server/auth";
import { getLoyaltyOverview } from "@/server/loyalty-admin";
import { saveLoyaltyRulesAction } from "@/server/loyalty-admin-actions";

export const dynamic = "force-dynamic";
const input = "w-full rounded-2xl border border-plum/20 bg-white px-4 py-3 text-base";
const card = "space-y-4 rounded-3xl bg-white p-6 shadow-sm shadow-plum/5";

export default async function LoyaltyPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ q?: string; ok?: string; err?: string }> }) {
  const { locale } = await params; const sp = await searchParams;
  setRequestLocale(locale);
  const { permissions } = await requireStaffPage(locale, "loyalty.view");
  const canManage = permissions.includes("loyalty.manage");
  const t = await getTranslations({ locale, namespace: "Admin.loyalty" });
  const d = await getLoyaltyOverview(sp.q ?? "");
  const lang = locale === "ar" ? "ar-EG" : "en-GB";
  const count = (n: number) => new Intl.NumberFormat(lang).format(n);
  const when = (iso: string) => new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" }).format(new Date(iso));
  const worth = Math.floor(d.outstanding / d.rules.points_per_redemption_unit) * d.rules.egp_per_redemption_unit;
  const rules = [
    { name: "earn", value: d.rules.earn_points_per_egp, step: "0.01" },
    { name: "unit", value: d.rules.points_per_redemption_unit, step: "1" },
    { name: "value", value: d.rules.egp_per_redemption_unit, step: "0.01" },
    { name: "min", value: d.rules.min_redeem_points, step: "1" },
    { name: "percent", value: d.rules.max_redeem_percent_of_order, step: "1" },
  ] as const;
  return (
    <>
      <div><h1 className="text-3xl font-bold">{t("title")}</h1><p className="text-plum-500">{t("lead")}</p></div>
      <ErpFlash ok={sp.ok} err={sp.err} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Kpi label={t("holders")} value={count(d.holders)} />
        <Kpi label={t("outstanding")} value={count(d.outstanding)} />
        <Kpi label={t("worth")} value={formatMoney(worth, locale as "en" | "ar")} hint={t("worthHint")} />
      </div>
      <form action={saveLoyaltyRulesAction} className={card}>
        <input type="hidden" name="locale" value={locale} />
        <h2 className="text-xl font-bold">{t("rules")}</h2>
        <fieldset disabled={!canManage} className="space-y-4">
          <label className="flex items-center gap-3 font-semibold"><input type="checkbox" name="enabled" defaultChecked={d.rules.enabled} className="h-5 w-5 accent-plum" />{t("enabled")}</label>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {rules.map((r) => (
              <label key={r.name} className="flex flex-col gap-1.5 text-sm font-medium">{t(`fields.${r.name}`)}
                <input name={r.name} type="number" step={r.step} min="0" required defaultValue={r.value} dir="ltr" className={`${input} text-start`} />
              </label>
            ))}
          </div>
        </fieldset>
        <p className="text-sm text-plum-500">{t("how")}</p>
        {canManage && <button className="rounded-full bg-plum px-6 py-3 text-sm font-semibold text-blush">{t("save")}</button>}
      </form>
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <section className={card}>
          <h2 className="text-xl font-bold">{t("members")}</h2>
          <form className="flex gap-2"><input name="q" defaultValue={sp.q ?? ""} placeholder={t("search")} aria-label={t("search")} className={input} /><button className="shrink-0 rounded-full border-2 border-plum px-5 text-sm font-semibold">{t("find")}</button></form>
          {d.members.length === 0 ? <p className="text-sm text-plum-500">{t("noMembers")}</p> : (
            <ul className="divide-y divide-plum/10 text-sm">
              {d.members.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div><Link prefetch={false} href={`/admin/customers/${m.id}`} className="font-semibold underline underline-offset-4">{m.name}</Link><p className="text-xs text-plum-500" dir="ltr">{m.phone}</p></div>
                  <span className="font-bold tabular-nums">{count(m.balance)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className={card}>
          <h2 className="text-xl font-bold">{t("recent")}</h2>
          {d.recent.length === 0 ? <p className="text-sm text-plum-500">{t("noHistory")}</p> : (
            <ul className="divide-y divide-plum/10 text-sm">
              {d.recent.map((x) => (
                <li key={x.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div><Link prefetch={false} href={`/admin/customers/${x.customerId}`} className="font-semibold underline underline-offset-4">{x.customer}</Link><p className="text-xs text-plum-500">{t(`types.${x.type}`)}{x.note ? ` · ${x.note}` : ""} · {when(x.createdAt)}</p></div>
                  <span dir="ltr" className={`font-bold tabular-nums ${x.points < 0 ? "text-red-700" : "text-green-800"}`}>{x.points > 0 ? "+" : ""}{count(x.points)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
