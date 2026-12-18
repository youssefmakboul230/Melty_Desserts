import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { OrderSummary } from "@/components/store/order-summary";
import { PageHeading } from "@/components/store/page-heading";
import { PaymentPanel } from "@/components/store/payment-panel";
import { RememberOrder } from "@/components/store/remember-order";
import { TrackEvent } from "@/components/tracking/track-event";
import { Link } from "@/i18n/navigation";
import { formatMoney } from "@/lib/store/money";
import { waDigits } from "@/lib/checkout/phone";
import { getInstapayInfo, getOrderByToken } from "@/server/orders-public";
import { getPublicSettings, whatsappDigits } from "@/server/content";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function OrderPage({ params, searchParams }: { params: Promise<{ locale: string; number: string }>; searchParams: Promise<{ t?: string }> }) {
  const { locale, number } = await params;
  const { t: token = "" } = await searchParams;
  setRequestLocale(locale);
  const order = await getOrderByToken(number, token, locale);
  if (!order) notFound();
  const t = await getTranslations({ locale, namespace: "Store.order" });
  const instapayOrder = order.paymentMethod === "INSTAPAY";
  const awaitingProof = instapayOrder && order.status === "AWAITING_PAYMENT";
  const [instapay, { contact }] = await Promise.all([awaitingProof ? getInstapayInfo(locale) : Promise.resolve(null), getPublicSettings()]);
  const wa = whatsappDigits(contact.whatsapp_number);
  const rejection = order.proof?.status === "REJECTED" && order.paymentStatus === "REJECTED" ? { reason: order.proof.rejectionReason } : null;
  const headline = order.status === "CANCELLED" ? t("cancelled")
    : order.status === "AWAITING_PAYMENT_VERIFICATION" ? t("awaitingVerification")
    : order.status === "AWAITING_PAYMENT" ? t("thanksInstapay")
    : order.status === "DELIVERED" ? t("delivered")
    : order.paymentMethod === "COD" && order.status === "CONFIRMED" ? t("thanksCod") : t("confirmed");
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 pb-16 sm:px-6">
      <PageHeading title={t("title", { number: order.number })} lead={headline} />
      <RememberOrder number={order.number} token={token} />
      {/* Browser copy of the server Purchase (same event_id). COD only: InstaPay is reported when the payment is confirmed. Only for a fresh order, so reopening an old link never counts again. */}
      {order.paymentMethod === "COD" && order.status !== "CANCELLED" && order.ageMinutes < 30 && (
        <TrackEvent name="Purchase" once={order.number} eventId={`purchase_${order.number}`} remember
          params={{ value: order.total, currency: "EGP", order_id: order.number, content_type: "product", content_ids: order.items.map((i) => i.variantId), num_items: order.items.reduce((n, i) => n + i.qty, 0) }} />
      )}
      {awaitingProof && instapay?.link && (
        <a href={instapay.link} target="_blank" rel="noopener noreferrer"
          className="group flex items-center gap-4 rounded-3xl bg-gradient-to-br from-plum to-plum-700 p-5 text-blush shadow-xl shadow-plum/25 transition hover:-translate-y-0.5 hover:shadow-2xl">
          <span aria-hidden="true" className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-blush/15 ring-1 ring-blush/30">
            <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M7 7h11l-3-3M17 17H6l3 3" /><path d="M18 7 15 10M6 17l3-3" /></svg>
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-display text-xl font-bold">{t("pay.proceed")}</span>
            <span className="block text-sm text-blush/80">{t("pay.proceedAmount", { amount: formatMoney(order.total, locale) })}</span>
          </span>
          <span aria-hidden="true" className="text-2xl transition group-hover:translate-x-1 rtl:rotate-180 rtl:group-hover:-translate-x-1">→</span>
        </a>
      )}
      {awaitingProof && instapay?.link && <p className="-mt-3 px-2 text-sm text-plum-500">{t("pay.proceedHint")}</p>}
      {wa && order.status !== "CANCELLED" && (
        <div className="space-y-2 rounded-3xl bg-white p-5 shadow-sm shadow-plum/5">
          <h2 className="font-display text-lg font-bold">{t("confirmWa.title")}</h2>
          <p className="text-sm text-plum-500">{t("confirmWa.body")}</p>
          <a href={`https://wa.me/${waDigits(wa)}?text=${encodeURIComponent(t("confirmWa.message", { number: order.number }))}`} target="_blank" rel="noopener noreferrer"
            className="flex w-full items-center justify-center rounded-full bg-[#25D366] px-6 py-3 font-semibold text-white transition hover:brightness-95">{t("confirmWa.button")}</a>
        </div>
      )}
      <p className="rounded-2xl bg-blush/50 px-4 py-3 text-sm">{t("saveLink")}</p>
      <PaymentPanel number={order.number} token={token} total={order.total} customerName={order.name} instapay={instapay} whatsapp={wa ? waDigits(wa) : null} awaitingProof={awaitingProof} rejection={rejection} />
      <OrderSummary order={order} locale={locale} />
      <Link href={`/order/${order.number}/receipt?t=${encodeURIComponent(token)}`} className="me-5 inline-block text-sm underline underline-offset-4">{t("receipt")}</Link>
      <Link href="/track" className="inline-block text-sm underline underline-offset-4">{t("track")}</Link>
    </div>
  );
}
