"use client";
import { useState } from "react";
import { addVariantAction, deleteVariantAction, saveVariantsAction } from "@/server/erp-actions";

export type SizeRow = { id: string; sku: string; labelEn: string; labelAr: string; price: number; salePrice: number | null; weight: number | null; active: boolean; quantity: number | null; cost: number | null; order: number };
export type SizeLabels = { en: string; ar: string; sell: string; price: string; sale: string; cost: string; margin: string; weight: string; stock: string; remove: string; save: string; confirmRemove: string; hint: string; costHint: string; addTitle: string; add: string; sku: string; order: string };

const cell = "w-full min-w-20 rounded-xl border border-plum/20 bg-white px-3 py-2 text-sm";

function Margin({ price, sale, cost }: { price: string; sale: string; cost: string }) {
  const p = Number(sale || price); const c = Number(cost);
  if (!cost.trim() || !Number.isFinite(p) || !Number.isFinite(c) || p <= 0) return <span className="text-plum-300">—</span>;
  const profit = p - c;
  return <span className={profit < 0 ? "font-semibold text-red-700" : "font-semibold text-green-800"}>{Math.round((profit / p) * 100)}% · {profit.toFixed(2).replace(/\.00$/, "")}</span>;
}

function Row({ v, showCost, canCost, canManage, labels }: { v: SizeRow; showCost: boolean; canCost: boolean; canManage: boolean; labels: SizeLabels }) {
  const [price, setPrice] = useState(v.price > 0 ? String(v.price) : ""); const [sale, setSale] = useState(v.salePrice === null ? "" : String(v.salePrice)); const [cost, setCost] = useState(v.cost === null ? "" : String(v.cost));
  const n = (k: string) => `v.${v.id}.${k}`;
  return (
    <tr className="border-t border-plum/10 align-top">
      <td className="space-y-1 p-2"><input name={n("label_en")} defaultValue={v.labelEn} placeholder={labels.en} aria-label={labels.en} maxLength={80} dir="ltr" className={cell} /><input name={n("label_ar")} defaultValue={v.labelAr} placeholder={labels.ar} aria-label={labels.ar} maxLength={80} dir="rtl" className={cell} /><p className="px-1 text-[11px] text-plum-300" dir="ltr">{v.sku}</p><label className="flex items-center gap-2 px-1 text-[11px] text-plum-500">{labels.order}<input name={n("order")} type="number" min="0" max="999" defaultValue={v.order} className="w-16 rounded-lg border border-plum/20 px-2 py-1" /></label></td>
      <td className="p-2"><label className="flex items-center gap-2 py-2"><input type="checkbox" name={n("active")} defaultChecked={v.active} className="h-5 w-5 accent-plum" /><span className="sr-only">{labels.sell}</span></label></td>
      <td className="p-2"><input name={n("price")} value={price} onChange={(e) => setPrice(e.target.value)} type="number" step="0.01" min="0" inputMode="decimal" className={cell} aria-label={labels.price} /></td>
      <td className="p-2"><input name={n("sale")} value={sale} onChange={(e) => setSale(e.target.value)} type="number" step="0.01" min="0" inputMode="decimal" className={cell} aria-label={labels.sale} /></td>
      {showCost && <td className="p-2"><input name={n("cost")} value={cost} onChange={(e) => setCost(e.target.value)} type="number" step="0.01" min="0" inputMode="decimal" disabled={!canCost} className={`${cell} disabled:opacity-60`} aria-label={labels.cost} /></td>}
      {showCost && <td className="whitespace-nowrap p-2 py-4 text-sm"><Margin price={price} sale={sale} cost={cost} /></td>}
      <td className="p-2"><input name={n("weight")} defaultValue={v.weight ?? ""} type="number" step="1" min="1" inputMode="numeric" className={cell} aria-label={labels.weight} /></td>
      <td className="whitespace-nowrap p-2 py-4 text-sm tabular-nums">{v.quantity ?? "—"}</td>
      <td className="p-2">{canManage && <button formAction={deleteVariantAction} name="vid" value={v.id} formNoValidate onClick={(e) => { if (!confirm(labels.confirmRemove)) e.preventDefault(); }} className="rounded-full border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-50">{labels.remove}</button>}</td>
    </tr>
  );
}

/** Sizes and prices table (like the reference design): price, sale price, cost, live margin, stock. */
export function ProductSizes({ productId, locale, rows, showCost, canCost, canManage, labels }: { productId: string; locale: string; rows: SizeRow[]; showCost: boolean; canCost: boolean; canManage: boolean; labels: SizeLabels }) {
  return (
    <div className="space-y-5">
      <form action={saveVariantsAction} className="space-y-3">
        <input type="hidden" name="id" value={productId} /><input type="hidden" name="locale" value={locale} />
        <div className="overflow-x-auto rounded-2xl border border-plum/10 bg-cream/60">
          <table className="w-full min-w-[40rem] text-start text-sm">
            <thead><tr className="text-xs font-semibold text-plum-500">
              <th className="p-3 text-start">{labels.en} / {labels.ar}</th><th className="p-3 text-start">{labels.sell}</th><th className="p-3 text-start">{labels.price}</th><th className="p-3 text-start">{labels.sale}</th>
              {showCost && <th className="p-3 text-start">{labels.cost}</th>}{showCost && <th className="p-3 text-start">{labels.margin}</th>}<th className="p-3 text-start">{labels.weight}</th><th className="p-3 text-start">{labels.stock}</th><th />
            </tr></thead>
            <tbody>{rows.map((v) => <Row key={v.id} v={v} showCost={showCost} canCost={canCost} canManage={canManage} labels={labels} />)}</tbody>
          </table>
        </div>
        <p className="text-xs text-plum-500">{labels.hint}{showCost ? ` ${labels.costHint}` : ""}</p>
        {canManage && <button className="rounded-full bg-plum px-6 py-3 text-sm font-semibold text-blush">{labels.save}</button>}
      </form>
      {canManage && (
        <form action={addVariantAction} className="space-y-3 rounded-2xl border border-dashed border-plum/25 p-4">
          <input type="hidden" name="id" value={productId} /><input type="hidden" name="locale" value={locale} />
          <h3 className="text-sm font-bold">{labels.addTitle}</h3>
          <div className="grid gap-3 sm:grid-cols-5">
            <input name="label_en" aria-label={labels.en} placeholder={labels.en} maxLength={80} dir="ltr" className={cell} /><input name="label_ar" aria-label={labels.ar} placeholder={labels.ar} maxLength={80} dir="rtl" className={cell} />
            <input name="price" type="number" step="0.01" min="0" aria-label={labels.price} placeholder={labels.price} inputMode="decimal" className={cell} />
            {canCost ? <input name="cost" type="number" step="0.01" min="0" aria-label={labels.cost} placeholder={labels.cost} inputMode="decimal" className={cell} /> : <span />}
            <input name="weight" type="number" step="1" min="1" aria-label={labels.weight} placeholder={labels.weight} inputMode="numeric" className={cell} />
          </div>
          <button className="rounded-full border-2 border-plum px-5 py-2 text-sm font-semibold hover:bg-plum hover:text-blush">{labels.add}</button>
        </form>
      )}
    </div>
  );
}
