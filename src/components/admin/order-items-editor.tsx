"use client";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { ItemDetails } from "@/components/admin/item-details";
import { BoxPicker, boxReady } from "@/components/store/box-picker";
import { useRouter } from "@/i18n/navigation";
import type { EditError } from "@/lib/admin/order-edit";
import { addItem, lineKey, removeItem, setQty, type CartItem } from "@/lib/store/cart-core";
import { formatMoney } from "@/lib/store/money";
import { quoteAction, type Quote } from "@/server/checkout";
import { editOrderItemsAction } from "@/server/order-edit-actions";
import type { SellableVariant } from "@/server/staff-order-data";

export type EditableOrder = {
  id: string; seen: string; subtotal: number; deliveryFee: number; discount: number; total: number;
  items: { id: string; name: string; label: string | null; unit: number; qty: number }[];
};
const card = "space-y-4 rounded-2xl bg-white p-5";
const field = "w-full rounded-xl border border-plum/20 bg-white px-3 py-2 text-sm";

function Stepper({ value, min, name, onChange }: { value: number; min: number; name: string; onChange: (n: number) => void }) {
  const t = useTranslations("Admin.editOrder");
  const b = "grid h-10 w-10 place-items-center rounded-full border border-plum/30 text-lg font-bold transition hover:bg-blush/60 disabled:opacity-40";
  return (
    <span className="flex shrink-0 items-center gap-2" dir="ltr">
      <button type="button" className={b} disabled={value <= min} aria-label={t("less", { name })} onClick={() => onChange(value - 1)}>−</button>
      <output aria-label={t("qtyOf", { name })} className="w-7 text-center font-bold tabular-nums">{value}</output>
      <button type="button" className={b} disabled={value >= 99} aria-label={t("more", { name })} onClick={() => onChange(value + 1)}>+</button>
    </span>
  );
}

/** Change what is in one order. Nothing is saved until the button is pressed; the new total is shown first. */
export function OrderItemsEditor({ order, variants }: { order: EditableOrder; variants: SellableVariant[] }) {
  const t = useTranslations("Admin.editOrder");
  const n = useTranslations("Admin.newOrder");
  const o = useTranslations("Admin.order");
  const locale = useLocale() as "en" | "ar";
  const router = useRouter();
  const [qty, setQtys] = useState<Record<string, number>>(() => Object.fromEntries(order.items.map((i) => [i.id, i.qty])));
  const [added, setAdded] = useState<CartItem[]>([]);
  const [pick, setPick] = useState("");
  const [picks, setPicks] = useState<string[]>([]);
  const [quote, setQuote] = useState<{ sig: string; quote: Quote } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<EditError | null>(null);
  const req = useRef(0);

  // Today's price of the added products, from the database.
  const sig = JSON.stringify(added);
  useEffect(() => {
    const id = ++req.current;
    if (added.length === 0) return;
    const timer = setTimeout(async () => {
      const r = await quoteAction({ items: added, locale }).catch(() => null);
      if (id === req.current && r?.ok) setQuote({ sig, quote: r.quote });
    }, 250);
    return () => clearTimeout(timer);
  }, [sig, added, locale]);

  const priced = added.length === 0 ? null : quote?.sig === sig ? quote.quote : undefined;       // undefined = still loading
  const kept = order.items.reduce((a, i) => a + i.unit * qty[i.id], 0);
  const subtotal = kept + (priced?.subtotal ?? 0);
  const total = subtotal + order.deliveryFee - order.discount;
  const changed = added.length > 0 || order.items.some((i) => qty[i.id] !== i.qty);
  const empty = added.length === 0 && order.items.every((i) => qty[i.id] === 0);
  const issue = priced?.issues.find((i) => i.variant_id);
  const variant = variants.find((v) => v.id === pick);
  const box = variant?.box ?? null;
  const pending = pick !== "";       // a product was chosen but "add" was not pressed yet

  function add() {
    if (!pick || (box && !boxReady(box.size, picks))) return;
    setAdded((cur) => addItem(cur, pick, 1, 99, box ? picks : undefined));
    setPick(""); setPicks([]); setError(null);
  }
  async function save() {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      const r = await editOrderItemsAction({ id: order.id, seen: order.seen, items: order.items.filter((i) => qty[i.id] !== i.qty).map((i) => ({ itemId: i.id, qty: qty[i.id] })), add: added });
      if (r.ok) { router.push(`/admin/orders/${order.id}?ok=edited`); return; }
      setError(r.error);
    } catch {
      setError("failed");
    }
    setBusy(false);
  }

  const row = "flex justify-between gap-3";
  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <section className={card}>
          <h2 className="text-xl font-bold">{t("current")}</h2>
          <ul className="divide-y divide-plum/10 text-sm">
            {order.items.map((i) => {
              const q = qty[i.id];
              const set = (v: number) => { setQtys((c) => ({ ...c, [i.id]: v })); setError(null); };
              return (
                <li key={i.id} className="flex flex-wrap items-center gap-3 py-3">
                  <span className={`min-w-0 flex-1 basis-52 ${q === 0 ? "line-through opacity-60" : ""}`}><b>{i.name}</b><ItemDetails label={i.label} qty={q} locale={locale} className="text-xs text-plum-500" /><span className="block text-xs text-plum-500">{t("each", { price: formatMoney(i.unit, locale) })}</span></span>
                  {q === 0
                    ? <button type="button" onClick={() => set(i.qty)} className="rounded-full border border-plum/30 px-4 py-2 font-semibold">{t("undoRemove")}</button>
                    : <><Stepper value={q} min={1} name={i.name} onChange={set} /><button type="button" onClick={() => set(0)} className="px-2 py-2 text-red-700 underline">{n("remove")}</button></>}
                  <span className="w-24 text-end font-semibold tabular-nums">{formatMoney(i.unit * q, locale)}</span>
                </li>
              );
            })}
          </ul>
        </section>

        <section className={card}>
          <h2 className="text-xl font-bold">{t("addTitle")}</h2>
          <p className="text-xs text-plum-500">{t("addHint")}</p>
          <div className="flex gap-2">
            <select value={pick} onChange={(e) => { setPick(e.target.value); setPicks([]); }} aria-label={n("pick")} className={field}>
              <option value="">{n("pick")}</option>
              {variants.map((v) => <option key={v.id} value={v.id} disabled={v.stock < 1}>{v.name} ({n("stock", { n: v.stock })})</option>)}
            </select>
            <button type="button" onClick={add} disabled={!pick || (!!box && !boxReady(box.size, picks))} className="shrink-0 rounded-full border border-plum px-5 text-sm font-semibold transition hover:bg-plum hover:text-blush disabled:opacity-40">{n("add")}</button>
          </div>
          {box && <BoxPicker size={box.size} choices={box.choices} value={picks} onChange={setPicks} />}
          {added.length > 0 && (
            <ul className="divide-y divide-plum/10 text-sm">
              {added.map((i) => {
                const key = lineKey(i);
                const name = variants.find((v) => v.id === i.variantId)?.name ?? "";
                const line = priced?.lines.find((l) => l.key === key);
                return (
                  <li key={key} className="flex flex-wrap items-center gap-3 py-3">
                    <span className="min-w-0 flex-1 basis-52"><b>{name}</b><ItemDetails label={line?.choices} qty={i.qty} locale={locale} className="text-xs text-plum-500" />{line && <span className="block text-xs text-plum-500">{t("each", { price: formatMoney(line.unit, locale) })}</span>}</span>
                    <Stepper value={i.qty} min={1} name={name} onChange={(v) => setAdded((c) => setQty(c, key, v))} />
                    <button type="button" onClick={() => setAdded((c) => removeItem(c, key))} className="px-2 py-2 text-red-700 underline">{n("remove")}</button>
                    <span className="w-24 text-end font-semibold tabular-nums">{line ? formatMoney(line.total, locale) : "…"}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <aside className={`${card} lg:sticky lg:top-6`} aria-live="polite">
        <h2 className="text-xl font-bold">{t("newTotal")}</h2>
        <dl className="space-y-1 text-sm">
          <div className={row}><dt>{o("subtotal")}</dt><dd className="tabular-nums">{priced === undefined ? "…" : formatMoney(subtotal, locale)}</dd></div>
          <div className={row}><dt>{o("deliveryFee")}</dt><dd className="tabular-nums">{formatMoney(order.deliveryFee, locale)}</dd></div>
          {order.discount > 0 && <div className={row}><dt>{o("discount")}</dt><dd className="tabular-nums">−{formatMoney(order.discount, locale)}</dd></div>}
          <div className={`${row} text-plum-500`}><dt>{t("before")}</dt><dd className="tabular-nums">{formatMoney(order.total, locale)}</dd></div>
          <div className={`${row} border-t border-plum/10 pt-2 text-lg font-bold`}><dt>{o("total")}</dt><dd className="tabular-nums">{priced === undefined ? "…" : formatMoney(total, locale)}</dd></div>
        </dl>
        {issue && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{t(`errors.${issue.code === "INSUFFICIENT_STOCK" ? "stock" : "unavailable"}`)}</p>}
        {empty && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{t("errors.empty")}</p>}
        {pending && <p className="rounded-xl bg-amber-50 p-3 text-sm">{t("pressAdd")}</p>}
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{t(`errors.${error}`)}</p>}
        <button type="button" onClick={save} disabled={busy || !changed || empty || pending || !!issue || priced === undefined} className="w-full rounded-full bg-plum px-5 py-3 text-sm font-semibold text-blush transition hover:bg-plum-700 disabled:opacity-60">{busy ? t("saving") : t("save")}</button>
        <p className="text-xs text-plum-500">{t("hint")}</p>
      </aside>
    </div>
  );
}
