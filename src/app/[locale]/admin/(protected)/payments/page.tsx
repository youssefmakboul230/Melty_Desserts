import { getTranslations, setRequestLocale } from "next-intl/server";
import { Flash } from "@/components/admin/flash";
import { StatusBadge } from "@/components/admin/status-badge";
import { Link } from "@/i18n/navigation";
import { formatMoney } from "@/lib/store/money";
import { verificationQueue, type OrderRow } from "@/server/admin-data";
import { assignProofAction } from "@/server/admin-actions";
import { requireStaffPage } from "@/server/auth";
import { unmatchedPictures } from "@/server/unmatched-proofs";

export const dynamic = "force-dynamic";

export default async function PaymentsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { locale } = await params;
  const sp = await searchParams;
  setRequestLocale(locale);
  const { permissions } = await requireStaffPage(locale);
  if (!permissions.includes("payments.view") && !permissions.includes("payments.verify")) await requireStaffPage(locale, "payments.view");
  const t = await getTranslations({ locale, namespace: "Admin.payments" });
  const { waiting, other } = await verificationQueue();
  const canVerify = permissions.includes("payments.verify");
  const pictures = canVerify ? await unmatchedPictures() : [];
  const errors = await getTranslations({ locale, namespace: "Admin.order.errors" });
  const errText = sp.err && ["forbidden", "invalid", "failed", "state", "duplicate"].includes(sp.err) ? errors(sp.err) : null;
  const since = (iso: string) => new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" }).format(new Date(iso));
  const row = (r: OrderRow, proof: boolean) => (
    <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-plum/10 p-4">
      <div className="space-y-1">
        <Link prefetch={false} href={`/admin/orders/${r.id}`} className="font-bold underline underline-offset-4" dir="ltr">{r.order_number}</Link>
        <p className="text-sm text-plum-500">{r.customer_name} · <span dir="ltr">{r.phone}</span></p>
        <p className="text-xs text-plum-500">{proof ? t("waiting", { since: since(r.created_at) }) : t("noProof")}</p>
      </div>
      <div className="flex items-center gap-3"><span className="text-lg font-bold tabular-nums">{formatMoney(r.total, locale)}</span><StatusBadge value={r.status} kind="order" locale={locale} />{proof && <Link prefetch={false} href={`/admin/orders/${r.id}`} className="rounded-full bg-plum px-4 py-2 text-sm font-semibold text-blush">{t("open")}</Link>}</div>
    </li>
  );
  return (
    <>
      <h1 className="text-3xl font-bold">{t("title")}</h1>
      <p className="text-plum-500">{t("lead")}</p>
      <Flash ok={sp.ok} err={sp.err} okText={null} errText={errText} />
      {waiting.length === 0 ? <p className="rounded-2xl bg-white p-8 text-center text-plum-500">{t("none")}</p> : <ul className="space-y-3 rounded-2xl bg-white p-4">{waiting.map((r) => row(r, true))}</ul>}
      {other.length > 0 && (<><h2 className="pt-4 text-xl font-bold">{t("other")}</h2><ul className="space-y-3 rounded-2xl bg-white p-4">{other.map((r) => row(r, false))}</ul></>)}
      {pictures.length > 0 && (
        <>
          <h2 className="pt-4 text-xl font-bold">{t("unmatched")}</h2>
          <p className="text-sm text-plum-500">{t("unmatchedHint")}</p>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {pictures.map((x) => (
              <li key={x.id} className="space-y-2 rounded-2xl bg-white p-4 text-sm">
                <a href={x.url} target="_blank" rel="noopener noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={x.url} alt={t("unmatched")} className="h-48 w-full rounded-xl bg-cream object-contain" />
                </a>
                <p>{x.name} <span dir="ltr">{x.from}</span><span className="block text-xs text-plum-500">{since(x.at)}</span></p>
                {other.length > 0 ? (
                  <form action={assignProofAction} className="space-y-2">
                    <input type="hidden" name="locale" value={locale} /><input type="hidden" name="message" value={x.id} />
                    <select name="order" required aria-label={t("chooseOrder")} className="w-full rounded-xl border border-plum/20 bg-white px-3 py-2">
                      <option value="">{t("chooseOrder")}</option>
                      {other.map((o) => <option key={o.id} value={o.id}>{o.order_number} · {o.customer_name} · {formatMoney(o.total, locale)}</option>)}
                    </select>
                    <button className="rounded-full bg-plum px-4 py-2 font-semibold text-blush">{t("attach")}</button>
                  </form>
                ) : <p className="text-plum-500">{t("noPendingOrders")}</p>}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
