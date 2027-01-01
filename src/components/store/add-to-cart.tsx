"use client";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Link } from "@/i18n/navigation";
import { initialVariant, savingOf, showsSavings } from "@/lib/store/size-offer";
import { flyToCart } from "@/lib/store/fly-to-cart";
import { formatMoney } from "@/lib/store/money";
import { metaTrack } from "@/lib/tracking/meta";
import type { VariantView } from "@/server/catalog";
import { BoxPicker, boxReady, type BoxChoice } from "./box-picker";
import { useCart } from "./cart-provider";

export function AddToCart({ variants, name, box, note }: { variants: VariantView[]; name?: string; box?: { size: number | null; choices: BoxChoice[] }; note?: React.ReactNode }) {
  const t = useTranslations("Store");
  const locale = useLocale();
  const { add } = useCart();
  const firstAvailable = initialVariant(variants);
  const savings = showsSavings(variants);
  const [variantId, setVariantId] = useState(firstAvailable.id);
  const [rawQty, setQty] = useState(1);
  const [done, setDone] = useState(false);
  const [picks, setPicks] = useState<string[]>([]);
  const variant = variants.find((v) => v.id === variantId) ?? firstAvailable;
  const max = Math.max(1, variant.stock?.maxQty ?? 1);
  const available = variant.priced && !!variant.stock?.inStock;
  const qty = Math.min(rawQty, max);   // derived, so switching to a variant with less stock can never over-select

  return (
    <div className="space-y-5">
      {variants.length > 1 && (
        <fieldset>
          <legend className="mb-2 text-sm font-semibold">{t("product.size")}</legend>
          <div className="flex flex-wrap gap-2">
            {variants.map((v) => {
              const selected = v.id === variantId;
              const out = v.priced && !v.stock?.inStock;
              return (
                <label key={v.id} className={`relative cursor-pointer rounded-full border-2 px-4 py-2 text-sm font-medium transition has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 ${selected ? "border-plum bg-plum text-blush" : "border-plum/25 hover:border-plum"} ${out ? "opacity-60" : ""}`}>
                  <input type="radio" name="variant" value={v.id} checked={selected} onChange={() => { setVariantId(v.id); setDone(false); }} className="sr-only" />
                  <span>{v.label ?? v.sku}</span>
                  {/* the space keeps the Arabic letters of the two labels from joining */}{" "}
                  {!out && savings && savingOf(v) > 0 && <span className="ms-1 rounded-full bg-gold px-2 py-0.5 text-xs font-semibold text-white">{t("common.save", { amount: formatMoney(savingOf(v), locale) })}</span>}
                  {out && <span className="ms-1 text-xs">({t("common.soldOut")})</span>}
                </label>
              );
            })}
          </div>
        </fieldset>
      )}

      <div className="flex flex-wrap items-baseline gap-3" aria-live="polite">
        <span className="text-3xl font-bold tabular-nums">{variant.priced ? formatMoney(variant.unit, locale) : t("common.priceSoon")}</span>
        {variant.onSale && <s className="text-lg tabular-nums text-plum-300">{formatMoney(variant.price, locale)}</s>}
        {variant.onSale && <span className="rounded-full bg-plum px-3 py-1 text-xs font-semibold text-blush">{t("common.off", { percent: variant.discountPercent })}</span>}
      </div>

      {note}

      {box && <BoxPicker size={box.size} choices={box.choices} value={picks} onChange={(next) => { setPicks(next); setDone(false); }} />}

      {variant.priced && (
        <p className={`text-sm font-medium ${available ? "text-plum" : "text-plum-300"}`}>
          {!available ? t("common.soldOut") : variant.stock?.lowStock ? t("common.lowStock") : t("common.inStock")}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-4">
        <div className="inline-flex items-center rounded-full border-2 border-plum/25" role="group" aria-label={t("common.quantity")}>
          <button type="button" onClick={() => setQty(Math.max(1, qty - 1))} disabled={!available || qty <= 1} aria-label={t("common.decrease")} className="h-11 w-11 rounded-full text-xl transition hover:bg-plum/10 disabled:opacity-30">−</button>
          <output aria-live="polite" className="w-10 text-center font-semibold tabular-nums">{qty}</output>
          <button type="button" onClick={() => setQty(Math.min(max, qty + 1))} disabled={!available || qty >= max} aria-label={t("common.increase")} className="h-11 w-11 rounded-full text-xl transition hover:bg-plum/10 disabled:opacity-30">+</button>
        </div>
        <button type="button" disabled={!available || (!!box && !boxReady(box.size, picks))}
          onClick={(e) => { add(variant.id, qty, max, box ? picks : undefined); metaTrack("AddToCart", { content_ids: [variant.id], content_name: name, content_type: "product", value: Number((variant.unit * qty).toFixed(2)), currency: "EGP", num_items: qty }); setDone(true); if (box) setPicks([]); flyToCart(e.currentTarget); }}
          className="inline-flex h-12 min-w-48 flex-1 items-center justify-center rounded-full bg-plum px-8 font-semibold text-blush transition hover:bg-plum-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 sm:flex-none">
          {t("common.addToCart")}
        </button>
      </div>

      <p role="status" className="min-h-6 text-sm">
        {done && <>
          <span className="font-semibold">✓ {t("common.added")}.</span>{" "}
          <Link href="/cart" className="underline underline-offset-4">{t("common.viewCart")}</Link>
        </>}
      </p>
    </div>
  );
}
