"use client";
import { NextIntlClientProvider, useLocale, useTranslations, type AbstractIntlMessages } from "next-intl";
import { ItemDetails } from "@/components/item-details";
import { LogoMark } from "@/components/store/logo";
import { RECEIPT_W } from "@/lib/admin/receipt-sheets";
import { formatMoney } from "@/lib/store/money";

export type SheetOrder = {
  id: string; order_number: string; status: string; created_at: string; customer_name: string; phone: string;
  delivery_zone_name: string; address_line: string; address_details: string | null; payment_method: string; payment_status: string;
  subtotal: number; delivery_fee: number; discount: number; loyalty_discount: number; total: number;
  order_items: { product_name_en: string; product_name_ar: string | null; variant_label: string | null; unit_price: number; quantity: number; line_total: number }[];
};

export const receiptDate = (iso: string, locale: string) =>
  new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Africa/Cairo" }).format(new Date(iso));

/** Receipt language, chosen separately from the language of the admin pages. */
export type ReceiptLang = { lang: "ar" | "en"; messages: AbstractIntlMessages };

export function MiniReceipt({ lang, ...props }: { order: SheetOrder; shopPhone: string; scale?: number; lang: ReceiptLang }) {
  return <NextIntlClientProvider locale={lang.lang} messages={lang.messages}><ReceiptBody {...props} /></NextIntlClientProvider>;
}

/** The same content as the normal receipt, in a narrow till-roll shape. Sized in mm/pt so the preview and the paper match. */
function ReceiptBody({ order: o, shopPhone, scale = 1 }: { order: SheetOrder; shopPhone: string; scale?: number }) {
  const locale = useLocale();
  const t = useTranslations("Receipt");
  const tc = useTranslations("Store.checkout");
  const ts = useTranslations("Status");
  const money = (n: number) => formatMoney(Number(n), locale);
  const line = "flex justify-between gap-2";
  return (
    <article data-receipt={o.id} lang={locale} dir={locale === "ar" ? "rtl" : "ltr"} className="break-words border border-dashed border-neutral-400 bg-white text-black" style={{ width: `${RECEIPT_W}mm`, padding: "2.5mm", fontSize: "8pt", lineHeight: 1.35, zoom: scale }}>
      <header className="flex items-center justify-between gap-2 border-b border-neutral-400" style={{ paddingBottom: "1.2mm" }}>
        <span dir="ltr" className="font-latin flex items-center gap-1 font-extrabold" style={{ fontSize: "9pt" }}><LogoMark className="h-[5mm] w-auto shrink-0" />Melty Desserts</span>
        <span dir="ltr" className="font-bold">{o.order_number}</span>
      </header>
      <p style={{ marginTop: "1mm" }}>{receiptDate(o.created_at, locale)}</p>
      <p className="font-bold"><bdi>{o.customer_name}</bdi> · <bdi dir="ltr">{o.phone}</bdi></p>
      <p><bdi>{o.delivery_zone_name}</bdi>: <bdi>{o.address_line}</bdi>{o.address_details && <>{locale === "ar" ? "، " : ", "}<bdi>{o.address_details}</bdi></>}</p>
      <ul className="border-y border-neutral-400" style={{ margin: "1.2mm 0", padding: "0.8mm 0" }}>
        {o.order_items.map((i, n) => (
          <li key={n} className={line}>
            <span className="min-w-0"><b className="tabular-nums">{new Intl.NumberFormat(locale === "ar" ? "ar-EG" : "en-GB").format(i.quantity)} ×</b> {(locale === "ar" ? i.product_name_ar : null) ?? i.product_name_en}{i.quantity > 1 ? ` (${money(i.unit_price)})` : ""}<ItemDetails label={i.variant_label} qty={i.quantity} locale={locale} /></span>
            <span className="shrink-0 tabular-nums">{money(i.line_total)}</span>
          </li>
        ))}
      </ul>
      <p className={line}><span>{tc("subtotal")}</span><span>{money(o.subtotal)}</span></p>
      <p className={line}><span>{tc("deliveryFee")}</span><span>{Number(o.delivery_fee) === 0 ? tc("free") : money(o.delivery_fee)}</span></p>
      {Number(o.discount) > 0 && <p className={line}><span>{tc("discount")}</span><span>−{money(o.discount)}</span></p>}
      {Number(o.loyalty_discount) > 0 && <p className={line}><span>{tc("points.line")}</span><span>−{money(o.loyalty_discount)}</span></p>}
      <p className={`${line} font-bold`} style={{ fontSize: "10pt" }}><span>{tc("total")}</span><span>{money(o.total)}</span></p>
      <p>{ts(`method.${o.payment_method}`)} · {ts(`pay.${o.payment_status}`)}</p>
      <footer className="border-t border-neutral-400 text-center" style={{ marginTop: "1mm", paddingTop: "0.8mm" }}>{t("thanks")}{shopPhone && <> <bdi dir="ltr">{shopPhone}</bdi></>}</footer>
    </article>
  );
}
