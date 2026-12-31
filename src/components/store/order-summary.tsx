import { ItemDetails } from "@/components/item-details";
import { getTranslations } from "next-intl/server";
import { formatMoney } from "@/lib/store/money";
import type { OrderView } from "@/server/orders-public";

const STEPS = ["CONFIRMED", "PREPARING", "READY_FOR_DELIVERY", "OUT_FOR_DELIVERY", "DELIVERED"] as const;

/** Read-only order details shared by the order page and "track my order". Shows nothing internal (no staff notes, no ids). */
export async function OrderSummary({ order, locale, limited = false }: { order: OrderView; locale: string; limited?: boolean }) {
  const t = await getTranslations({ locale, namespace: "Store.order" });
  const ts = await getTranslations({ locale, namespace: "Status" });
  const reached = new Set(order.timeline.map((x) => x.status));
  const cancelled = order.status === "CANCELLED";
  const date = (iso: string) => new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" }).format(new Date(iso));
  return (
    <div className="space-y-6">
      <section className="rounded-3xl bg-white p-6 shadow-sm shadow-plum/5">
        <h2 className="mb-4 font-display text-xl font-bold">{t("timeline")}</h2>
        {cancelled ? (
          <p className="rounded-2xl bg-red-50 p-4 text-red-800">{t("cancelled")}{order.cancelReason ? ` ${t("reason", { reason: order.cancelReason })}` : ""}</p>
        ) : (
          <ol className="space-y-3">
            {(order.paymentMethod === "INSTAPAY" ? (["AWAITING_PAYMENT", "AWAITING_PAYMENT_VERIFICATION", ...STEPS] as const) : STEPS).map((s) => {
              const done = reached.has(s);
              const current = order.status === s;
              const at = order.timeline.filter((x) => x.status === s).at(-1)?.at;
              return (
                <li key={s} className={`flex items-center gap-3 ${done ? "" : "text-plum-300"}`} aria-current={current ? "step" : undefined}>
                  <span aria-hidden="true" className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${current ? "bg-plum text-blush ring-4 ring-plum/15" : done ? "bg-plum/80 text-blush" : "border border-plum/25"}`}>{done ? "✓" : ""}</span>
                  <span className={current ? "font-semibold" : ""}>{ts(s)}</span>
                  {at && <span className="ms-auto text-xs text-plum-300">{date(at)}</span>}
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {!limited && <>
      <section className="rounded-3xl bg-white p-6 shadow-sm shadow-plum/5">
        <h2 className="mb-3 font-display text-xl font-bold">{t("items")}</h2>
        <ul className="divide-y divide-plum/10 text-sm">
          {order.items.map((i, n) => (
            <li key={n} className="flex justify-between gap-3 py-2"><span>{i.name} <span className="text-plum-300">×{i.qty}</span><ItemDetails label={i.label} qty={i.qty} locale={locale} className="text-plum-500" /></span><span className="tabular-nums">{formatMoney(i.total, locale)}</span></li>
          ))}
        </ul>
        <dl className="mt-3 space-y-1.5 border-t border-plum/10 pt-3 text-sm">
          <div className="flex justify-between"><dt>{(await getTranslations({ locale, namespace: "Store.checkout" }))("subtotal")}</dt><dd className="tabular-nums">{formatMoney(order.subtotal, locale)}</dd></div>
          <div className="flex justify-between"><dt>{(await getTranslations({ locale, namespace: "Store.checkout" }))("deliveryFee")}</dt><dd className="tabular-nums">{order.deliveryFee === 0 ? (await getTranslations({ locale, namespace: "Store.checkout" }))("free") : formatMoney(order.deliveryFee, locale)}</dd></div>
          {order.discount > 0 && <div className="flex justify-between text-green-800"><dt>{(await getTranslations({ locale, namespace: "Store.checkout" }))("discount")}</dt><dd className="tabular-nums">−{formatMoney(order.discount, locale)}</dd></div>}
          {order.loyaltyDiscount > 0 && <div className="flex justify-between text-green-800"><dt>{(await getTranslations({ locale, namespace: "Store.checkout" }))("points.line")}</dt><dd className="tabular-nums">−{formatMoney(order.loyaltyDiscount, locale)}</dd></div>}
          <div className="flex justify-between border-t border-plum/10 pt-2 text-lg font-bold"><dt>{(await getTranslations({ locale, namespace: "Store.checkout" }))("total")}</dt><dd className="tabular-nums">{formatMoney(order.total, locale)}</dd></div>
          <div className="flex justify-between text-plum-500"><dt>{ts("method." + order.paymentMethod)}</dt><dd>{ts("pay." + order.paymentStatus)}</dd></div>
        </dl>
      </section>

      <section className="rounded-3xl bg-white p-6 text-sm shadow-sm shadow-plum/5">
        <h2 className="mb-3 font-display text-xl font-bold">{t("delivery")}</h2>
        <p className="font-semibold">{order.name}</p>
        <p dir="ltr" className="text-start text-plum-500">{order.phone}</p>
        <p className="mt-2">{order.zone}: {order.address}{order.details ? `، ${order.details}` : ""}</p>
        {order.notes && <p className="mt-2 text-plum-500">{order.notes}</p>}
      </section>
      </>}
    </div>
  );
}
