import { getTranslations } from "next-intl/server";
import { formatMoney } from "@/lib/store/money";
import { getCustomerStats } from "@/server/analytics";

/** The analytics drill-down on a customer's page. */
export async function CustomerInsights({ locale, customerId }: { locale: string; customerId: string }) {
  const t = await getTranslations({ locale, namespace: "Admin.analytics" });
  const [c] = await getCustomerStats(customerId);
  if (!c) return null;
  const lang = locale === "ar" ? "ar-EG" : "en-GB";
  const day = (iso: string) => new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeZone: "Africa/Cairo" }).format(new Date(iso));
  const facts: [string, string][] = [
    [t("col.value"), formatMoney(c.lifetimeValue, locale as "en" | "ar")],
    [t("col.first"), day(c.first)],
    [t("col.last"), `${day(c.last)} (${t("days", { n: c.daysSinceLast })})`],
    [t("gap"), c.daysBetween === null ? "—" : c.daysBetween < 1 ? t("underDay") : t("days", { n: Math.round(c.daysBetween) })],
    [t("col.perMonth"), c.perMonth === null ? "—" : new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(c.perMonth)],
  ];
  return (
    <section className="space-y-3 rounded-3xl bg-white p-6 shadow-sm shadow-plum/5">
      <h2 className="text-xl font-bold">{t("insights")}</h2>
      <div className="flex flex-wrap gap-2">{c.segments.map((s) => <span key={s} className="rounded-full bg-blush px-3 py-1 text-sm font-semibold">{t(`segment.${s}`)}</span>)}</div>
      <dl className="grid gap-2 text-sm sm:grid-cols-2">{facts.map(([k, v]) => <div key={k} className="flex justify-between gap-3 rounded-2xl bg-cream px-3 py-2"><dt>{k}</dt><dd className="font-semibold">{v}</dd></div>)}</dl>
    </section>
  );
}
