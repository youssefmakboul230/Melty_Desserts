import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { OrderSummary } from "@/components/store/order-summary";
import { PageHeading } from "@/components/store/page-heading";
import { trackOrder } from "@/server/orders-public";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function TrackPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ n?: string; p?: string }> }) {
  const { locale } = await params;
  const { n = "", p = "" } = await searchParams;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "Store.track" });
  const searched = n.trim() !== "";
  const found = searched ? await trackOrder(n.slice(0, 20), p.slice(0, 30), locale) : null;
  const order = found?.order ?? null;
  const input = "w-full rounded-2xl border border-plum/20 bg-white px-4 py-3 outline-none focus:border-plum focus:ring-2 focus:ring-plum/20";
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 pb-16 sm:px-6">
      <PageHeading title={t("title")} lead={t("lead")} />
      <form method="get" className="grid gap-4 rounded-3xl bg-white p-6 shadow-sm shadow-plum/5 sm:grid-cols-2">
        <label className="space-y-1 text-sm font-semibold">{t("number")}
          <input name="n" defaultValue={n} placeholder={t("numberPlaceholder")} dir="ltr" required maxLength={20} className={`${input} font-normal`} />
        </label>
        <label className="space-y-1 text-sm font-semibold">{t("phone")}
          <input name="p" defaultValue={p} type="tel" inputMode="tel" dir="ltr" maxLength={30} autoComplete="tel" className={`${input} font-normal`} />
        </label>
        <button className="rounded-full bg-plum px-6 py-3 font-semibold text-blush transition hover:bg-plum-700 sm:col-span-2">{t("submit")}</button>
      </form>
      {searched && !order && <p role="alert" className="rounded-2xl bg-red-50 p-4 text-sm text-red-800">{t("notFound")}</p>}
      {order && (
        <>
          {order.paymentMethod === "INSTAPAY" && order.status === "AWAITING_PAYMENT" && <p className="rounded-2xl bg-blush/50 px-4 py-3 text-sm">{t("needLink")}</p>}
          {!found?.full && <p className="rounded-2xl bg-blush/50 px-4 py-3 text-sm">{t("addPhone")}</p>}
          <OrderSummary order={order} locale={locale} limited={!found?.full} />
        </>
      )}
    </div>
  );
}
