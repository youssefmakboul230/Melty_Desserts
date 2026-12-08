import { setStockAction } from "@/server/erp-actions";

/** "How many do you have?" for one size: type the number, or press the button when it has run out. */
export function StockForm({ locale, variantId, quantity, back, labels }: { locale: string; variantId: string; quantity: number; back: string; labels: { qty: string; save: string; out: string } }) {
  return (
    <form action={setStockAction} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="locale" value={locale} /><input type="hidden" name="variant" value={variantId} /><input type="hidden" name="back" value={back} />
      <label className="flex flex-col gap-1 text-xs font-semibold">{labels.qty}
        <input key={quantity} name="quantity" type="number" min="0" max="100000" step="1" required inputMode="numeric" defaultValue={quantity} className="w-24 rounded-xl border border-plum/20 bg-white px-3 py-2 text-sm" />
      </label>
      <button className="rounded-full bg-plum px-5 py-2 text-sm font-semibold text-blush">{labels.save}</button>
      {quantity > 0 && <button name="out" value="1" formNoValidate className="rounded-full border border-red-300 px-4 py-2 text-sm font-semibold text-red-800 hover:bg-red-50">{labels.out}</button>}
    </form>
  );
}
