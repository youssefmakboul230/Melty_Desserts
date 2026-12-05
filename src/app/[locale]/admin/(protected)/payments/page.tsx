import { getTranslations, setRequestLocale } from "next-intl/server";
import { StatusBadge } from "@/components/admin/status-badge";
import { Link } from "@/i18n/navigation";
import { formatMoney } from "@/lib/store/money";
import { verificationQueue, type OrderRow } from "@/server/admin-data";
import { requireStaffPage } from "@/server/auth";

export const dynamic = "force-dynamic";

export default async function PaymentsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { permissions } = await requireStaffPage(locale);
  if (!permissions.includes("payments.view") && !permissions.includes("payments.verify")) await requireStaffPage(locale, "payments.view");
  const t = await getTranslations({ locale, namespace: "Admin.payments" });
  const { waiting, other } = await verificationQueue();
  const since = (iso: string) => new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" }).format(new Date(iso));
  const row = (r: OrderRow, proof: boolean) => (
    <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-plum/10 p-4">
      <div className="space-y-1">
        <Link href={`/admin/orders/${r.id}`} className="font-bold underline underline-offset-4" dir="ltr">{r.order_number}</Link>
        <p className="text-sm text-plum-500">{r.customer_name} · <span dir="ltr">{r.phone}</span></p>
        <p className="text-xs text-plum-500">{proof ? t("waiting", { since: since(r.created_at) }) : t("noProof")}</p>
      </div>
      <div className="flex items-center gap-3"><span className="text-lg font-bold tabular-nums">{formatMoney(r.total, locale)}</span><StatusBadge value={r.status} kind="order" locale={locale} />{proof && <Link href={`/admin/orders/${r.id}`} className="rounded-full bg-plum px-4 py-2 text-sm font-semibold text-blush">{t("open")}</Link>}</div>
    </li>
  );
  return (
    <>
      <h1 className="text-3xl font-bold">{t("title")}</h1>
      <p className="text-plum-500">{t("lead")}</p>
      {waiting.length === 0 ? <p className="rounded-2xl bg-white p-8 text-center text-plum-500">{t("none")}</p> : <ul className="space-y-3 rounded-2xl bg-white p-4">{waiting.map((r) => row(r, true))}</ul>}
      {other.length > 0 && (<><h2 className="pt-4 text-xl font-bold">{t("other")}</h2><ul className="space-y-3 rounded-2xl bg-white p-4">{other.map((r) => row(r, false))}</ul></>)}
    </>
  );
}
