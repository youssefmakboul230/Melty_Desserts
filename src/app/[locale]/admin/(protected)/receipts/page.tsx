import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { AutoRefresh } from "@/components/admin/auto-refresh";
import type { ReceiptLang, SheetOrder } from "@/components/admin/mini-receipt";
import { ReceiptSheets } from "@/components/admin/receipt-sheets";
import { Link } from "@/i18n/navigation";
import { listSheetOrders, SHEET_ORDERS_MAX } from "@/server/admin-data";
import { requireStaffPage } from "@/server/auth";
import { getPublicSettings } from "@/server/content";

export const dynamic = "force-dynamic";

/** Receipts laid out on A4 sheets, to print on a normal printer and cut apart by hand. New orders appear by themselves. */
export default async function ReceiptSheetsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ lang?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireStaffPage(locale, "orders.view");
  const [t, orders, { contact }] = await Promise.all([getTranslations({ locale, namespace: "Admin.sheets" }), listSheetOrders(), getPublicSettings()]);
  const asked = (await searchParams).lang;
  const lang: ReceiptLang["lang"] = asked === "ar" || asked === "en" ? asked : locale === "ar" ? "ar" : "en";
  const { Receipt, Status, Store } = (await getMessages({ locale: lang })) as Record<string, Record<string, ReceiptLang["messages"]>>;
  const receiptLang: ReceiptLang = { lang, messages: { Receipt, Status, Store: { checkout: Store.checkout } } };
  const now = new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", { timeStyle: "medium", timeZone: "Africa/Cairo" }).format(new Date());
  return (
    <>
      <AutoRefresh seconds={30} />
      <div>
        <h1 className="text-3xl font-bold">{t("title")}</h1>
        <p className="text-plum-500">{t("lead")}</p>
        <p className="text-xs text-plum-500">{orders ? t("updated", { time: now }) : null}</p>
      </div>
      <nav aria-label={t("language")} className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold">{t("language")}</span>
        {([["ar", "عربي"], ["en", "English"]] as const).map(([k, label]) => (
          <Link key={k} prefetch={false} replace scroll={false} lang={k} href={`/admin/receipts?lang=${k}`} aria-current={k === lang ? "page" : undefined} className={`rounded-full px-5 py-2 font-semibold transition ${k === lang ? "bg-plum text-blush" : "bg-white hover:bg-blush/60"}`}>{label}</Link>
        ))}
      </nav>
      {orders && orders.length >= SHEET_ORDERS_MAX && <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm">{t("limit", { n: SHEET_ORDERS_MAX })}</p>}
      {orders ? <ReceiptSheets key={lang} lang={receiptLang} orders={orders as (SheetOrder & { active: boolean; editedAt: string | null })[]} shopPhone={contact.phone ?? ""} /> : <p role="alert" className="rounded-2xl bg-red-50 p-6">{t("failed")}</p>}
    </>
  );
}
