import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { OrderSummary } from "@/components/store/order-summary";
import { PageHeading } from "@/components/store/page-heading";
import { PaymentPanel } from "@/components/store/payment-panel";
import { Link } from "@/i18n/navigation";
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
      <p className="rounded-2xl bg-blush/50 px-4 py-3 text-sm">{t("saveLink")}</p>
      <PaymentPanel number={order.number} token={token} total={order.total} customerName={order.name} instapay={instapay} whatsapp={wa ? waDigits(wa) : null} awaitingProof={awaitingProof} rejection={rejection} />
      <OrderSummary order={order} locale={locale} />
      <Link href="/track" className="inline-block text-sm underline underline-offset-4">{t("track")}</Link>
    </div>
  );
}
