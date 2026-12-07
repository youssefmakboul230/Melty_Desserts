import { getTranslations } from "next-intl/server";
import { getCustomerLoyalty } from "@/server/loyalty-admin";
import { adjustPointsAction } from "@/server/loyalty-admin-actions";

const input = "w-full rounded-2xl border border-plum/20 bg-white px-4 py-3 text-base";

/** Points balance, history and a manual correction (with a reason) on the customer's page. */
export async function CustomerLoyalty({ locale, customerId, canManage }: { locale: string; customerId: string; canManage: boolean }) {
  const t = await getTranslations({ locale, namespace: "Admin.loyalty" });
  const d = await getCustomerLoyalty(customerId);
  const lang = locale === "ar" ? "ar-EG" : "en-GB";
  const count = (n: number) => new Intl.NumberFormat(lang).format(n);
  const when = (iso: string) => new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" }).format(new Date(iso));
  return (
    <section className="space-y-4 rounded-3xl bg-white p-6 shadow-sm shadow-plum/5">
      <h2 className="text-xl font-bold">{t("title")}</h2>
      <p><span className="text-3xl font-bold tabular-nums">{count(d.balance)}</span> <span className="text-sm text-plum-500">{t("points")}</span></p>
      {canManage && (
        <form action={adjustPointsAction} className="grid gap-2 sm:grid-cols-[8rem_1fr_auto]">
          <input type="hidden" name="locale" value={locale} /><input type="hidden" name="id" value={customerId} />
          <input name="points" type="number" step="1" required placeholder={t("adjustPoints")} aria-label={t("adjustPoints")} dir="ltr" className={input} />
          <input name="reason" required minLength={3} maxLength={200} placeholder={t("adjustReason")} aria-label={t("adjustReason")} className={input} />
          <button className="rounded-full border-2 border-plum px-5 py-2 text-sm font-semibold">{t("adjust")}</button>
        </form>
      )}
      {d.history.length === 0 ? <p className="text-sm text-plum-500">{t("noHistory")}</p> : (
        <ul className="divide-y divide-plum/10 text-sm">
          {d.history.map((x) => (
            <li key={x.id} className="flex items-center justify-between gap-3 py-2">
              <p>{t(`types.${x.type}`)}{x.note ? ` · ${x.note}` : ""}<span className="block text-xs text-plum-500">{when(x.createdAt)}</span></p>
              <p className="text-end"><span dir="ltr" className={`font-bold tabular-nums ${x.points < 0 ? "text-red-700" : "text-green-800"}`}>{x.points > 0 ? "+" : ""}{count(x.points)}</span><span className="block text-xs text-plum-500">{t("balanceAfter", { points: x.balanceAfter })}</span></p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
