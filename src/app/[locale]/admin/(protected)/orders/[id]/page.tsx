import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CopyLink } from "@/components/admin/copy-link";
import { CustomerMessage } from "@/components/admin/customer-message";
import { Flash } from "@/components/admin/flash";
import { StatusBadge } from "@/components/admin/status-badge";
import { ItemDetails } from "@/components/admin/item-details";
import { Link } from "@/i18n/navigation";
import { canEditItems } from "@/lib/admin/order-edit";
import { orderMessages } from "@/lib/order-message";
import { nextStatuses, type OrderStatus } from "@/lib/order-status";
import { formatMoney } from "@/lib/store/money";
import { waDigits } from "@/lib/checkout/phone";
import { makeOrderToken } from "@/lib/checkout/token";
import { getOrderDetail, proofUrl } from "@/server/admin-data";
import { addNoteAction, adjustOrderAction, cancelOrderAction, changeStatusAction, markCodCollectedAction, markRefundedAction, recordWhatsappProofAction, verifyPaymentAction } from "@/server/admin-actions";
import { requireStaffPage } from "@/server/auth";

export const dynamic = "force-dynamic";
const card = "space-y-3 rounded-2xl bg-white p-5";
const field = "w-full rounded-xl border border-plum/20 bg-white px-3 py-2 text-sm";
const btn = "rounded-full bg-plum px-5 py-2 text-sm font-semibold text-blush transition hover:bg-plum-700";

export default async function OrderDetailPage({ params, searchParams }: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { locale, id } = await params;
  const sp = await searchParams;
  setRequestLocale(locale);
  const { permissions } = await requireStaffPage(locale, "orders.view");
  const d = await getOrderDetail(id);
  if (!d) notFound();
  const t = await getTranslations({ locale, namespace: "Admin.order" });
  const ts = await getTranslations({ locale, namespace: "Status" });
  const ar = locale === "ar";
  const can = (p: string) => (permissions as string[]).includes(p);
  const o = d.order;
  const status = o.status as OrderStatus;
  const date = (iso: string) => new Intl.DateTimeFormat(ar ? "ar-EG" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" }).format(new Date(iso));
  const who = (uid: string | null) => (uid ? (d.people[uid] ?? uid.slice(0, 8)) : t("system"));
  const total = Number(o.total);
  const awaitingVerification = status === "AWAITING_PAYMENT_VERIFICATION";
  const steps = nextStatuses(status).filter((s) => s !== "CANCELLED" && s !== "AWAITING_PAYMENT" && s !== "AWAITING_PAYMENT_VERIFICATION" && !(s === "CONFIRMED"));
  const proofs = await Promise.all(d.proofs.map(async (p) => ({ p, url: can("payments.view") ? await proofUrl(p.storage_path as string | null) : null })));
  const hidden = (<><input type="hidden" name="id" value={o.id} /><input type="hidden" name="locale" value={locale} /></>);
  const okText = sp.ok && ["status", "note", "adjusted", "edited", "cancelled", "verified", "rejected", "requested", "proof", "refunded", "collected"].includes(sp.ok) ? (sp.ok === "refunded" ? t("refundDone") : sp.ok === "collected" ? t("collectedDone") : t(`messages.${sp.ok}`)) : null;
  const errText = sp.err && ["forbidden", "invalid", "failed", "reason", "state", "file", "duplicate", "locked", "amount", "nochange"].includes(sp.err) ? t(`errors.${sp.err}`) : null;
  const canAdjust = can("orders.adjust_price") && status !== "CANCELLED" && status !== "DELIVERED" && !(o.payment_method === "INSTAPAY" && status !== "AWAITING_PAYMENT");
  const canEdit = can("orders.adjust_price") && canEditItems({ status, payment_method: o.payment_method });
  const canCancel = can("orders.cancel") && status !== "CANCELLED" && status !== "DELIVERED";
  const reasonOf = (r: { label_en: string; label_ar: string }) => (ar ? r.label_ar : r.label_en);
  const cancelledReason = o.cancellation_reason || (d.reasons.find((r) => r.code === o.cancellation_reason_code) ? reasonOf(d.reasons.find((r) => r.code === o.cancellation_reason_code)!) : o.cancellation_reason_code);

  // WhatsApp is not connected: staff send one of these messages to the customer themselves.
  const secret = process.env.SUPABASE_SECRET_KEY;
  const token = can("orders.create") && secret ? await makeOrderToken(o.order_number, secret) : null;
  const customerMessages = can("orders.create") ? orderMessages({
    number: o.order_number, name: o.customer_name, status, paymentMethod: o.payment_method,
    items: d.items.map((i) => ({ nameAr: i.product_name_ar as string | null, nameEn: i.product_name_en as string, label: i.variant_label as string | null, qty: i.quantity as number, total: Number(i.line_total) })),
    deliveryFee: Number(o.delivery_fee), discount: Number(o.discount) + Number(o.loyalty_discount), total,
    link: token ? (l) => `${process.env.NEXT_PUBLIC_SITE_URL ?? ""}/${l}/order/${o.order_number}?t=${token}` : null,
  }) : null;
  const tm = await getTranslations({ locale, namespace: "Admin.customerMessage" });

  return (
    <>
      <Link href="/admin/orders" className="text-sm underline underline-offset-4">← {(await getTranslations({ locale, namespace: "Admin.orders" }))("title")}</Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-bold" dir="ltr">{o.order_number}</h1>
        <StatusBadge value={status} kind="order" locale={locale} /><StatusBadge value={o.payment_status} kind="pay" locale={locale} /><StatusBadge value={o.payment_method} kind="method" locale={locale} />
        <Link prefetch={false} href={`/admin/orders/${o.id}/receipt?print=1`} className={btn}>🖨 {t("printReceipt")}</Link>
        {canEdit && <Link prefetch={false} href={`/admin/orders/${o.id}/edit`} className="rounded-full border border-plum px-5 py-2 text-sm font-semibold transition hover:bg-plum hover:text-blush">✎ {t("editItems")}</Link>}
      </div>
      <p className="text-sm text-plum-500">{t("placed", { date: date(o.created_at) })}</p>
      <Flash ok={sp.ok} err={sp.err} okText={okText} errText={errText} />
      {customerMessages && (["ar", "en"] as const).map((lang) => <CustomerMessage key={`${lang}:${customerMessages[lang]}`} message={customerMessages[lang]} lang={lang} digits={waDigits(o.whatsapp_number || o.phone)}
        labels={{ title: tm(`title.${lang}`), hint: tm("hint"), copy: tm("copy"), copied: tm("copied"), open: tm("open") }} />)}
      {o.payment_status === "REFUND_REVIEW" && (
        <section className="space-y-3 rounded-2xl border-2 border-red-300 bg-red-50 p-5">
          <p className="font-semibold text-red-900">{t("refundWarning")}</p>
          {can("payments.refund_record") && (
            <form action={markRefundedAction} className="flex flex-wrap gap-2">{hidden}<input name="note" maxLength={500} placeholder={t("refundNote")} aria-label={t("refundNote")} className={`${field} max-w-md`} /><button className={btn}>{t("markRefunded")}</button></form>
          )}
        </section>
      )}

      {awaitingVerification && can("payments.verify") && (
        <section className={`${card} border-2 border-orange-300`}>
          <h2 className="text-xl font-bold">{t("verify")}</h2>
          <p className="text-sm text-plum-500">{t("verifyHint", { total: formatMoney(total, locale), number: o.order_number })}</p>
          <form action={verifyPaymentAction} className="space-y-3">
            {hidden}
            <label className="block space-y-1 text-sm font-semibold">{t("reasonLabel")}<textarea name="notes" maxLength={500} rows={2} className={`${field} font-normal`} /></label>
            <p className="text-xs text-plum-500">{t("reasonRequired")}</p>
            <div className="flex flex-wrap gap-2">
              <button name="action" value="CONFIRMED" className="rounded-full bg-green-700 px-5 py-2 text-sm font-semibold text-white">{t("confirmPayment")}</button>
              <button name="action" value="REJECTED" className="rounded-full bg-red-700 px-5 py-2 text-sm font-semibold text-white">{t("rejectPayment")}</button>
              <button name="action" value="REQUESTED_NEW" className="rounded-full border border-plum px-5 py-2 text-sm font-semibold">{t("requestNew")}</button>
            </div>
          </form>
        </section>
      )}
      {awaitingVerification && !can("payments.verify") && <p className="rounded-2xl bg-orange-50 p-4 text-sm">{t("verifyNotAllowed")}</p>}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <section className={card}>
            <h2 className="text-xl font-bold">{t("items")}</h2>
            <ul className="divide-y divide-plum/10 text-sm">
              {d.items.map((i) => <li key={i.id as string} className="flex justify-between gap-3 py-2"><span><b>{(ar ? (i.product_name_ar as string) : null) ?? (i.product_name_en as string)}</b> <span className="text-plum-500" dir="ltr">×{i.quantity as number} · {i.sku as string}</span><ItemDetails label={i.variant_label as string | null} qty={i.quantity as number} locale={locale} className="text-plum-700" /></span><span className="tabular-nums">{formatMoney(Number(i.line_total), locale)}</span></li>)}
            </ul>
            <dl className="space-y-1 border-t border-plum/10 pt-3 text-sm">
              <div className="flex justify-between"><dt>{t("subtotal")}</dt><dd className="tabular-nums">{formatMoney(Number(o.subtotal), locale)}</dd></div>
              <div className="flex justify-between"><dt>{t("deliveryFee")}</dt><dd className="tabular-nums">{formatMoney(Number(o.delivery_fee), locale)}</dd></div>
              {Number(o.loyalty_discount) > 0 && <div className="flex justify-between"><dt>{t("pointsDiscount", { points: o.loyalty_points_redeemed })}</dt><dd className="tabular-nums">−{formatMoney(Number(o.loyalty_discount), locale)}</dd></div>}
              {Number(o.discount) > 0 && <div className="flex justify-between"><dt>{t("discount")}{o.discount_code ? ` (${o.discount_code})` : ""}</dt><dd className="tabular-nums">−{formatMoney(Number(o.discount), locale)}</dd></div>}
              <div className="flex justify-between border-t border-plum/10 pt-2 text-lg font-bold"><dt>{t("total")}</dt><dd className="tabular-nums">{formatMoney(total, locale)}</dd></div>
            </dl>
            {d.itemChanges.length > 0 && (
              <div className="space-y-2 border-t border-plum/10 pt-3 text-sm"><h3 className="font-semibold">{t("itemLog")}</h3>
                <ul className="space-y-2">{d.itemChanges.map((c) => <li key={c.id} className="rounded-xl bg-blush/30 p-3"><p>{(ar ? c.product_name_ar : null) ?? c.product_name_en}: {c.old_quantity === 0 ? t("itemAdded", { n: c.new_quantity }) : c.new_quantity === 0 ? t("itemRemoved", { n: c.old_quantity }) : t("itemChanged", { from: c.old_quantity, to: c.new_quantity })}</p><p className="mt-1 text-xs text-plum-500">{who(c.created_by)} · {date(c.created_at)}</p></li>)}</ul></div>
            )}
          </section>

          <section className={card}>
            <h2 className="text-xl font-bold">{t("proofs")}</h2>
            {proofs.length === 0 ? <p className="text-sm text-plum-500">{t("noProofs")}</p> : (
              <ul className="space-y-3">
                {proofs.map(({ p, url }) => (
                  <li key={p.id as string} className="rounded-xl border border-plum/10 p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold">{t(`proofStatus.${p.status as string}`)}</span><span className="text-plum-500">{t("proofSubmitted", { date: date(p.submitted_at as string) })} · {t("proofSource", { source: p.source as string })}</span></div>
                    {url ? <a href={url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block underline underline-offset-4">{t("viewProof")} ↗</a>
                      : <p className="mt-2 text-plum-500">{p.file_deleted_at ? t("proofGone") : p.storage_path ? "" : t("proofNoFile")}</p>}
                    {p.rejection_reason ? <p className="mt-1 text-red-800">{p.rejection_reason as string}</p> : null}
                    {p.review_notes ? <p className="mt-1 text-plum-500">{p.review_notes as string}</p> : null}
                  </li>
                ))}
              </ul>
            )}
            {status === "AWAITING_PAYMENT" && o.payment_method === "INSTAPAY" && can("payments.verify") && (
              <form action={recordWhatsappProofAction} className="space-y-2 border-t border-plum/10 pt-3">
                {hidden}<h3 className="font-semibold">{t("waProof")}</h3><p className="text-xs text-plum-500">{t("waProofHint")}</p>
                <label className="block text-sm">{t("waProofFile")}<input type="file" name="file" accept="image/jpeg,image/png,image/webp" className="mt-1 block w-full text-sm" /></label>
                <button className={btn}>{t("waProofButton")}</button>
              </form>
            )}
          </section>

          <section className={card}>
            <h2 className="text-xl font-bold">{t("notes")}</h2>
            <form action={addNoteAction} className="flex gap-2">{hidden}<input name="note" required maxLength={1000} placeholder={t("notePlaceholder")} aria-label={t("addNote")} className={field} /><button className={btn}>{t("addNote")}</button></form>
            {d.notes.length === 0 ? <p className="text-sm text-plum-500">{t("noNotes")}</p> : <ul className="space-y-2 text-sm">{d.notes.map((n) => <li key={n.id} className="rounded-xl bg-blush/30 p-3"><p className="whitespace-pre-line">{n.note}</p><p className="mt-1 text-xs text-plum-500">{who(n.created_by)} · {date(n.created_at)}</p></li>)}</ul>}
          </section>
        </div>

        <div className="space-y-6">
          <section className={card}>
            <h2 className="text-xl font-bold">{t("customer")}</h2>
            <p className="font-semibold">{o.customer_name}</p>
            <p dir="ltr" className="text-start">{o.phone}</p>
            {o.whatsapp_number && o.whatsapp_number !== o.phone ? <p dir="ltr" className="text-start text-sm text-plum-500">WhatsApp: {o.whatsapp_number}</p> : null}
            <p className="text-sm">{o.delivery_zone_name}: {o.address_line}{o.address_details ? `، ${o.address_details}` : ""}</p>
            {o.delivery_lat != null && o.delivery_lng != null && (
              <div className="space-y-2">
                <p className="text-sm"><a href={`https://www.google.com/maps?q=${Number(o.delivery_lat)},${Number(o.delivery_lng)}`} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-4">{t("openMap")} ↗</a>{o.delivery_distance_km != null ? <span className="text-plum-500"> · {t("distanceKm", { km: Number(o.delivery_distance_km) })}</span> : null}</p>
                <CopyLink url={`https://www.google.com/maps?q=${Number(o.delivery_lat)},${Number(o.delivery_lng)}`} label={t("copyMapLink")} done={t("mapLinkCopied")} />
              </div>
            )}
            {o.customer_notes ? <p className="rounded-xl bg-blush/30 p-3 text-sm"><span className="font-semibold">{t("customerNotes")}: </span>{o.customer_notes}</p> : null}
            <p className="text-xs text-plum-500">{t("customerLocale")}: {o.customer_locale}</p>
          </section>

          {status === "CANCELLED" ? (
            <section className={card}><p className="font-semibold text-red-900">{t("cancelledBy", { date: o.cancelled_at ? date(o.cancelled_at) : "", who: who(o.cancelled_by) })}</p>{cancelledReason ? <p className="text-sm">{t("cancelReasonLine", { reason: cancelledReason })}</p> : null}</section>
          ) : (
            <section className={card}>
              <h2 className="text-xl font-bold">{t("nextStep")}</h2>
              {awaitingVerification || status === "AWAITING_PAYMENT" ? <p className="text-sm text-plum-500">{t("verifyFirst")}</p>
                : steps.length === 0 ? <p className="text-sm text-plum-500">{t("noNext")}</p>
                : can("orders.update_status") ? (
                  <form action={changeStatusAction} className="space-y-2">{hidden}
                    <label className="block text-sm font-semibold">{t("moveTo")}<select name="to" className={`${field} mt-1 font-normal`}>{steps.map((s) => <option key={s} value={s}>{ts(s)}</option>)}</select></label>
                    <button className={btn}>{t("apply")}</button>
                  </form>
                ) : <p className="text-sm text-plum-500">{t("stepNotAllowed")}</p>}
              {status === "DELIVERED" && o.payment_method === "COD" && o.payment_status === "UNPAID" && can("orders.update_status") && (
                <form action={markCodCollectedAction} className="space-y-2 border-t border-plum/10 pt-3">{hidden}<p className="text-sm font-semibold">{t("codCollected")}</p><button className={btn}>{t("markCollected")}</button></form>
              )}
            </section>
          )}

          <section className={card}>
            <h2 className="text-xl font-bold">{t("history")}</h2>
            <ol className="space-y-2 text-sm">{d.history.map((h, n) => <li key={n}><span className="font-semibold">{ts(h.to_status)}</span> <span className="text-plum-500">· {date(h.created_at)} · {t("by", { who: who(h.changed_by) })}</span>{h.reason ? <span className="block text-plum-500">{h.reason}</span> : null}</li>)}</ol>
          </section>

          {(canAdjust || d.adjustments.length > 0) && (
            <section className={card}>
              <h2 className="text-xl font-bold">{t("adjust.title")}</h2>
              {canAdjust ? (
                <form action={adjustOrderAction} className="space-y-3">
                  {hidden}<p className="text-xs text-plum-500">{t("adjust.hint")}</p>
                  <label className="block text-sm font-semibold">{t("adjust.fee")}<input name="fee" type="number" step="0.01" min="0" defaultValue={Number(o.delivery_fee)} className={`${field} mt-1 font-normal`} /></label>
                  <label className="block text-sm font-semibold">{t("adjust.extra")}<input name="extra" type="number" step="0.01" min="0" defaultValue="0" className={`${field} mt-1 font-normal`} /></label>
                  <label className="block text-sm font-semibold">{t("adjust.reason")}<input name="reason" required maxLength={300} className={`${field} mt-1 font-normal`} /></label>
                  <div className="flex flex-wrap gap-2"><button className={btn}>{t("adjust.apply")}</button><button name="free" value="1" formNoValidate className="rounded-full border border-plum px-5 py-2 text-sm font-semibold">{t("adjust.free")}</button></div>
                </form>
              ) : <p className="text-sm text-plum-500">{t("adjust.locked")}</p>}
              {d.adjustments.length > 0 && (
                <div className="space-y-2 border-t border-plum/10 pt-3 text-sm"><h3 className="font-semibold">{t("adjust.log")}</h3>
                  <ul className="space-y-2">{d.adjustments.map((a) => <li key={a.id} className="rounded-xl bg-blush/30 p-3"><p>{t("adjust.logLine", { oldFee: formatMoney(Number(a.old_delivery_fee), locale), newFee: formatMoney(Number(a.new_delivery_fee), locale), oldDisc: formatMoney(Number(a.old_discount), locale), newDisc: formatMoney(Number(a.new_discount), locale), oldTotal: formatMoney(Number(a.old_total), locale), newTotal: formatMoney(Number(a.new_total), locale) })}</p><p className="mt-1 text-xs text-plum-500">{a.reason} · {who(a.created_by)} · {date(a.created_at)}</p></li>)}</ul></div>
              )}
            </section>
          )}

          {canCancel && (
            <details className="rounded-2xl border border-red-200 bg-white p-5">
              <summary className="cursor-pointer font-bold text-red-900">{t("cancelTitle")}</summary>
              <form action={cancelOrderAction} className="mt-3 space-y-3">
                {hidden}<p className="text-xs text-plum-500">{t("cancelWarning")}</p>
                <label className="block text-sm font-semibold">{t("cancelReason")}<select name="code" className={`${field} mt-1 font-normal`}>{d.reasons.map((r) => <option key={r.code} value={r.code}>{reasonOf(r)}</option>)}</select></label>
                <label className="block text-sm font-semibold">{t("cancelCustom")}<input name="custom" maxLength={300} className={`${field} mt-1 font-normal`} /></label>
                <label className="block text-sm font-semibold">{t("cancelNote")}<textarea name="note" rows={2} maxLength={1000} className={`${field} mt-1 font-normal`} /></label>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="notify" /> {t("notifyCustomer")}</label>
                {o.payment_method === "INSTAPAY" && o.payment_status === "PAID" && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-900">{t("refundWarning")}</p>}
                <button className="rounded-full bg-red-700 px-5 py-2 text-sm font-semibold text-white">{t("cancelButton")}</button>
              </form>
            </details>
          )}
        </div>
      </div>
    </>
  );
}
