"use client";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "@/i18n/navigation";
import { lineKey } from "@/lib/store/cart-core";
import { freeDeliveryProgress } from "@/lib/store/free-delivery";
import { formatMoney } from "@/lib/store/money";
import { metaTrack } from "@/lib/tracking/meta";
import { getCartViewAction, type CartView } from "@/server/cart-actions";
import { useCart } from "./cart-provider";
import { ProductImage } from "./product-image";

const EMPTY_VIEW: CartView = { lines: [], subtotal: 0, hasIssues: false };

export function CartPage({ freeFrom }: { freeFrom: number | null }) {
  const t = useTranslations("Store");
  const locale = useLocale();
  const { items, ready, setQuantity, remove } = useCart();
  const [fetched, setView] = useState<CartView | null>(null);
  const [viewSig, setViewSig] = useState("");   // which cart contents `view` was priced for
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const reqId = useRef(0);

  const load = useCallback(async () => {
    const id = ++reqId.current;
    const sig = JSON.stringify(items);
    setLoading(true); setFailed(false);
    try {
      const v = await getCartViewAction({ locale, items });
      if (id === reqId.current) { setView(v); setViewSig(sig); }
    } catch {
      if (id === reqId.current) setFailed(true);
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }, [items, locale]);

  useEffect(() => {
    if (!ready) return;
    if (items.length === 0) return;
    const timer = setTimeout(load, 200);   // debounce rapid quantity clicks
    return () => clearTimeout(timer);
  }, [ready, items, load]);

  // Reconcile local cart with what the server says exists (drops removed products, applies stock caps).
  useEffect(() => {
    const view = fetched;
    if (!view || viewSig !== JSON.stringify(items)) return;   // never reconcile against a stale pricing response
    const known = new Set(view.lines.map((l) => l.key));
    for (const i of items) if (!known.has(lineKey(i))) remove(lineKey(i));
    for (const l of view.lines) {
      const local = items.find((i) => lineKey(i) === l.key);
      if (local && l.available && local.qty !== l.qty) setQuantity(l.key, l.qty);
    }
  }, [fetched, viewSig]); // eslint-disable-line react-hooks/exhaustive-deps

  const view = items.length === 0 ? EMPTY_VIEW : fetched;
  if (!ready || (view === null && !failed)) return <p role="status" className="py-16 text-center text-plum-300">{t("cart.loading")}</p>;
  if (failed && !view) {
    return (
      <div role="alert" className="space-y-4 py-16 text-center">
        <p>{t("cart.error")}</p>
        <button type="button" onClick={load} className="rounded-full bg-plum px-6 py-2.5 font-medium text-blush">{t("cart.retry")}</button>
      </div>
    );
  }
  const lines = view?.lines ?? [];
  if (lines.length === 0) {
    return (
      <div className="mx-auto max-w-md space-y-4 py-16 text-center">
        <h2 className="font-display text-2xl font-semibold">{t("cart.empty")}</h2>
        <p className="text-plum-300">{t("cart.emptyHint")}</p>
        <Link href="/shop" className="inline-block rounded-full bg-plum px-8 py-3 font-semibold text-blush transition hover:bg-plum-700">{t("cart.continue")}</Link>
      </div>
    );
  }
  const free = freeFrom === null ? null : freeDeliveryProgress(view?.subtotal ?? 0, freeFrom);
  const count = lines.filter((l) => l.available).reduce((n, l) => n + l.qty, 0);
  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_22rem]">
      <div className={`space-y-4 transition-opacity ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
        {view?.hasIssues && <p role="status" className="rounded-2xl bg-blush-50 px-4 py-3 text-sm">{t("cart.issues")}</p>}
        <ul className="space-y-4">
          {lines.map((l) => (
            <li key={l.key} className="flex gap-4 rounded-3xl bg-blush-50 p-3 sm:p-4">
              <Link prefetch={false} href={`/product/${l.productSlug}`} className="h-24 w-24 shrink-0 overflow-hidden rounded-2xl sm:h-28 sm:w-28">
                <ProductImage url={l.image} alt={l.name} placeholderLabel={t("common.noImage")} className="h-full w-full" />
              </Link>
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link prefetch={false} href={`/product/${l.productSlug}`} className="font-display text-base font-semibold leading-snug hover:underline sm:text-lg">{l.name}</Link>
                    {l.label && <p className="text-sm text-plum-300">{l.label}</p>}
                    {l.choices && <p className="text-sm text-plum-500">{l.choices}</p>}
                  </div>
                  <button type="button" onClick={() => { metaTrack("RemoveFromCart", { content_ids: [l.variantId], content_name: l.name, content_type: "product", currency: "EGP" }); remove(l.key); }} className="shrink-0 text-sm underline underline-offset-4 hover:text-plum-500" aria-label={`${t("common.remove")}: ${l.name}`}>{t("common.remove")}</button>
                </div>
                {!l.available ? (
                  <p className="text-sm font-medium text-plum-300">{t("cart.unavailable")}</p>
                ) : (
                  <>
                    {l.adjusted && <p className="text-xs text-plum-300">{t("cart.qtyAdjusted")}</p>}
                    <div className="mt-auto flex flex-wrap items-center justify-between gap-3">
                      <div className="inline-flex items-center rounded-full border-2 border-plum/25" role="group" aria-label={t("common.quantity")}>
                        <button type="button" onClick={() => setQuantity(l.key, l.qty - 1)} aria-label={t("common.decrease")} className="h-9 w-9 rounded-full hover:bg-plum/10">−</button>
                        <output className="w-8 text-center text-sm font-semibold tabular-nums">{l.qty}</output>
                        <button type="button" onClick={() => setQuantity(l.key, l.qty + 1, l.maxQty)} disabled={l.qty >= l.maxQty} aria-label={t("common.increase")} className="h-9 w-9 rounded-full hover:bg-plum/10 disabled:opacity-30">+</button>
                      </div>
                      <p className="text-end">
                        <span className="block font-bold tabular-nums">{formatMoney(l.lineTotal, locale)}</span>
                        {l.onSale && <s className="text-xs tabular-nums text-plum-300">{formatMoney(l.listPrice * l.qty, locale)}</s>}
                      </p>
                    </div>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      </div>
      <aside className="h-fit space-y-4 rounded-3xl bg-plum p-6 text-blush lg:sticky lg:top-24" aria-label={t("cart.subtotal")}>
        <div className="flex items-baseline justify-between">
          <span>{t("cart.subtotal")} <span className="text-sm text-blush/70">({t("cart.items", { count })})</span></span>
          <span className="text-2xl font-bold tabular-nums">{formatMoney(view?.subtotal ?? 0, locale)}</span>
        </div>
        {free && (
          <div className="space-y-2 rounded-2xl bg-blush/15 p-3">
            <p role="status" className="text-sm font-semibold">{free.reached ? t("freeDelivery.reached") : t("freeDelivery.remaining", { amount: formatMoney(free.remaining, locale) })}</p>
            <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-blush/25"><div className="h-full rounded-full bg-blush transition-[width] duration-500" style={{ width: `${free.percent}%` }} /></div>
          </div>
        )}
        <p className="text-sm text-blush/80">{free?.reached ? t("freeDelivery.codeNote") : t("cart.deliveryNote")}</p>
        {view?.hasIssues
          ? <button type="button" disabled className="w-full cursor-not-allowed rounded-full bg-blush px-6 py-3 font-semibold text-plum opacity-60">{t("cart.checkout")}</button>
          : <Link href="/checkout" className="block w-full rounded-full bg-blush px-6 py-3 text-center font-semibold text-plum transition hover:bg-white">{t("cart.checkout")}</Link>}
        <Link href="/shop" className="block text-center text-sm underline underline-offset-4">{t("cart.continue")}</Link>
      </aside>
    </div>
  );
}
