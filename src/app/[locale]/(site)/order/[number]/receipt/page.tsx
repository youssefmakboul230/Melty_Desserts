import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { Receipt } from "@/components/receipt";
import { getOrderByToken } from "@/server/orders-public";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function ReceiptPage({ params, searchParams }: { params: Promise<{ locale: string; number: string }>; searchParams: Promise<{ t?: string }> }) {
  const { locale, number } = await params;
  const { t: token = "" } = await searchParams;
  setRequestLocale(locale);
  const order = await getOrderByToken(number, token, locale);
  if (!order) notFound();
  return <div className="px-4 py-8 print:p-0"><Receipt order={order} locale={locale} /></div>;
}
