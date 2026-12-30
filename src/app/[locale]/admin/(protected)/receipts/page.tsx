import { getTranslations, setRequestLocale } from "next-intl/server";
import { AutoRefresh } from "@/components/admin/auto-refresh";
import type { SheetOrder } from "@/components/admin/mini-receipt";
import { ReceiptSheets } from "@/components/admin/receipt-sheets";
import { listSheetOrders, SHEET_ORDERS_MAX } from "@/server/admin-data";
import { requireStaffPage } from "@/server/auth";
import { getPublicSettings } from "@/server/content";

export const dynamic = "force-dynamic";

/** Receipts laid out on A4 sheets, to print on a normal printer and cut apart by hand. New orders appear by themselves. */
export default async function ReceiptSheetsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireStaffPage(locale, "orders.view");
  const [t, orders, { contact }] = await Promise.all([getTranslations({ locale, namespace: "Admin.sheets" }), listSheetOrders(), getPublicSettings()]);
  const now = new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", { timeStyle: "medium", timeZone: "Africa/Cairo" }).format(new Date());
  return (
    <>
      <AutoRefresh seconds={30} />
      <div>
        <h1 className="text-3xl font-bold">{t("title")}</h1>
        <p className="text-plum-500">{t("lead")}</p>
        <p className="text-xs text-plum-500">{orders ? t("updated", { time: now }) : null}</p>
      </div>
      {orders && orders.length >= SHEET_ORDERS_MAX && <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm">{t("limit", { n: SHEET_ORDERS_MAX })}</p>}
      {orders ? <ReceiptSheets orders={orders as (SheetOrder & { active: boolean })[]} shopPhone={contact.phone ?? ""} /> : <p role="alert" className="rounded-2xl bg-red-50 p-6">{t("failed")}</p>}
    </>
  );
}
