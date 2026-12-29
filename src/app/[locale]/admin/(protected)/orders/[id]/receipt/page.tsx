import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { Receipt } from "@/components/receipt";
import { requireStaffPage } from "@/server/auth";
import { getOrderForStaff } from "@/server/orders-public";

export const dynamic = "force-dynamic";

export default async function StaffReceiptPage({ params, searchParams }: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ print?: string }> }) {
  const { locale, id } = await params;
  const { print } = await searchParams;
  setRequestLocale(locale);
  await requireStaffPage(locale, "orders.view");
  const order = await getOrderForStaff(id, locale);
  if (!order) notFound();
  return <Receipt order={order} locale={locale} autoPrint={print === "1"} />;
}
