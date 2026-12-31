import { getTranslations } from "next-intl/server";
import { ItemDetails } from "@/components/item-details";
import { PrintButton } from "@/components/print-button";
import { Logo } from "@/components/store/logo";
import { formatMoney } from "@/lib/store/money";
import { getPublicSettings } from "@/server/content";
import type { OrderView } from "@/server/orders-public";

/** Printable receipt. "Print" then "Save as PDF" in the browser gives the PDF; no server-side PDF library is needed. */
export async function Receipt({ order, locale, autoPrint = false }: { order: OrderView; locale: string; autoPrint?: boolean }) {
  const [t, tc, ts, { contact }] = await Promise.all([
    getTranslations({ locale, namespace: "Receipt" }), getTranslations({ locale, namespace: "Store.checkout" }), getTranslations({ locale, namespace: "Status" }), getPublicSettings(),
  ]);
  const money = (n: number) => formatMoney(n, locale as "en" | "ar");
  const date = new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Cairo" }).format(new Date(order.createdAt));
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PrintButton label={t("print")} auto={autoPrint} />
      <article className="space-y-5 rounded-3xl bg-white p-8 text-sm text-plum print:rounded-none print:p-0">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-plum/20 pb-4">
          <Logo />
          <div className="text-end"><h1 className="text-xl font-bold">{t("title")}</h1><p dir="ltr" className="font-semibold">{order.number}</p><p className="text-plum-500">{date}</p></div>
        </header>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><p className="font-bold">{t("to")}</p><p>{order.name}</p><p dir="ltr" className="text-start">{order.phone}</p><p>{order.zone}: {order.address}{order.details ? `، ${order.details}` : ""}</p></div>
          <div><p className="font-bold">{t("payment")}</p><p>{ts("method." + order.paymentMethod)}</p><p>{ts("pay." + order.paymentStatus)}</p><p className="mt-2 font-bold">{t("orderStatus")}</p><p>{ts(order.status)}</p></div>
        </div>
        <table className="w-full border-collapse">
          <thead><tr className="border-b border-plum/20 text-plum-500"><th className="py-2 text-start font-semibold">{t("item")}</th><th className="py-2 text-center font-semibold">{t("qty")}</th><th className="py-2 ps-4 text-end font-semibold">{t("price")}</th><th className="py-2 ps-4 text-end font-semibold">{t("amount")}</th></tr></thead>
          <tbody>{order.items.map((i, n) => <tr key={n} className="border-b border-plum/10"><td className="py-2 align-top"><b>{i.name}</b><ItemDetails label={i.label} qty={i.qty} locale={locale} className="leading-snug" /></td><td className="py-2 text-center align-top tabular-nums">{i.qty}</td><td className="whitespace-nowrap py-2 ps-4 text-end align-top tabular-nums">{money(i.unit)}</td><td className="whitespace-nowrap py-2 ps-4 text-end align-top tabular-nums">{money(i.total)}</td></tr>)}</tbody>
        </table>
        <dl className="ms-auto max-w-xs space-y-1">
          <div className="flex justify-between"><dt>{tc("subtotal")}</dt><dd>{money(order.subtotal)}</dd></div>
          <div className="flex justify-between"><dt>{tc("deliveryFee")}</dt><dd>{order.deliveryFee === 0 ? tc("free") : money(order.deliveryFee)}</dd></div>
          {order.discount > 0 && <div className="flex justify-between"><dt>{tc("discount")}</dt><dd>−{money(order.discount)}</dd></div>}
          {order.loyaltyDiscount > 0 && <div className="flex justify-between"><dt>{tc("points.line")}</dt><dd>−{money(order.loyaltyDiscount)}</dd></div>}
          <div className="flex justify-between border-t border-plum/20 pt-2 text-lg font-bold"><dt>{tc("total")}</dt><dd>{money(order.total)}</dd></div>
        </dl>
        <footer className="border-t border-plum/20 pt-4 text-center text-plum-500">
          <p className="font-semibold text-plum">{t("thanks")}</p>
          <p dir="ltr">{[contact.phone, contact.email].filter(Boolean).join(" · ")}</p>
        </footer>
      </article>
    </div>
  );
}
