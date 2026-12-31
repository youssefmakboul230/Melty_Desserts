"use client";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal, flushSync } from "react-dom";
import { addPrinted, getPrinted, getPrintedServer, removePrinted, subscribePrinted } from "@/components/admin/printed-store";
import { MiniReceipt, receiptDate, type ReceiptLang, type SheetOrder } from "@/components/admin/mini-receipt";
import { packSheets, printedIds, SHEET, sheetIds, type Sheet } from "@/lib/admin/receipt-sheets";

const PX_TO_MM = 25.4 / 96;
const PREVIEW = 0.42;
// While printing, only the chosen sheets are on the paper; the rest of the admin page is hidden.
const PRINT_CSS = `
.sheets-print { display: none; }
@media print {
  @page { size: A4 portrait; margin: 0; }
  body:has(> .sheets-print) > *:not(.sheets-print) { display: none !important; }
  .sheets-print { display: block; }
  .sheets-print > * { break-after: page; break-inside: avoid; }
  .sheets-print > *:last-child { break-after: auto; }
}`;

function SheetPage({ sheet, byId, shopPhone, lang }: { sheet: Sheet; byId: Map<string, SheetOrder>; shopPhone: string; lang: ReceiptLang }) {
  return (
    <div dir={lang.lang === "ar" ? "rtl" : "ltr"} className="flex items-start overflow-hidden bg-white" style={{ width: `${SHEET.width}mm`, height: `${SHEET.height - 0.5}mm`, padding: `${SHEET.margin}mm`, gap: `${SHEET.gap}mm` }}>
      {sheet.map((col, n) => (
        <div key={n} className="flex shrink-0 flex-col" style={{ gap: `${SHEET.gap}mm` }}>
          {col.map((p) => { const o = byId.get(p.id); return o ? <MiniReceipt key={p.id} order={o} scale={p.scale} shopPhone={shopPhone} lang={lang} /> : null; })}
        </div>
      ))}
    </div>
  );
}

/** active: orders still being worked on (these wait for printing). Delivered ones are only here so a printed sheet can be printed again. */
export function ReceiptSheets({ orders, shopPhone, lang }: { orders: (SheetOrder & { active: boolean; editedAt: string | null })[]; shopPhone: string; lang: ReceiptLang }) {
  const t = useTranslations("Admin.sheets");
  const locale = useLocale();
  const printed = useSyncExternalStore(subscribePrinted, getPrinted, getPrintedServer);
  const measureRef = useRef<HTMLDivElement>(null);
  const [heights, setHeights] = useState<ReadonlyMap<string, number> | null>(null);
  const [toPrint, setToPrint] = useState<Sheet[]>([]);
  const [asking, setAsking] = useState<string[][] | null>(null);

  // Real heights of every receipt, taken from a hidden copy; runs again when the fonts load or the orders change.
  useEffect(() => {
    const box = measureRef.current;
    if (!box) return;
    const ro = new ResizeObserver(() => {
      const next = new Map<string, number>();
      for (const el of box.querySelectorAll<HTMLElement>("[data-receipt]")) next.set(el.dataset.receipt!, el.getBoundingClientRect().height * PX_TO_MM + 0.5);
      if ([...next.values()].some((h) => h <= 0.5)) return;   // hidden while the print dialog is open
      setHeights(next);
    });
    ro.observe(box);
    box.querySelectorAll("[data-receipt]").forEach((el) => ro.observe(el));
    return () => ro.disconnect();
  }, [orders]);

  const byId = useMemo(() => new Map(orders.map((o) => [o.id, o])), [orders]);
  const pack = (ids: string[]) => packSheets(ids.flatMap((id) => { const h = heights?.get(id); return h && byId.has(id) ? [{ id, height: h }] : []; }));
  const done = printedIds(printed, orders);
  const waiting = orders.filter((o) => o.active && !done.has(o.id)).map((o) => o.id);
  const sheets = pack(waiting);
  const history = printed.filter((b) => b.ids.some((id) => byId.has(id))).slice(0, 30);

  const print = (list: Sheet[], ask: boolean) => {
    flushSync(() => { setToPrint(list); setAsking(ask ? list.map(sheetIds) : null); });
    window.print();
  };
  const range = (ids: string[]) => {
    const at = ids.map((id) => byId.get(id)?.created_at).filter((x): x is string => !!x).sort();
    return at.length === 0 ? "" : at.length === 1 ? receiptDate(at[0], locale) : t("range", { from: receiptDate(at[0], locale), to: receiptDate(at[at.length - 1], locale) });
  };
  const main = "rounded-full bg-plum px-5 py-2 text-sm font-semibold text-blush transition hover:bg-plum-700";
  const quiet = "rounded-full border border-plum/30 px-4 py-2 text-sm transition hover:bg-blush/60";

  return (
    <>
      <style>{PRINT_CSS}</style>
      <div aria-hidden="true" inert className="pointer-events-none fixed top-0 -z-10 h-0 w-0 overflow-hidden opacity-0" style={{ insetInlineStart: 0 }}>
        <div ref={measureRef} className="w-max">{orders.map((o) => <MiniReceipt key={o.id} order={o} shopPhone={shopPhone} lang={lang} />)}</div>
      </div>
      {toPrint.length > 0 && createPortal(<div className="sheets-print">{toPrint.map((s, n) => <SheetPage key={n} sheet={s} byId={byId} shopPhone={shopPhone} lang={lang} />)}</div>, document.body)}

      {asking && (
        <div role="alert" className="sticky top-2 z-20 flex flex-wrap items-center gap-3 rounded-2xl border border-plum/20 bg-amber-50 p-4 shadow-lg">
          <p className="font-semibold">{t("ask", { n: asking.length })}</p>
          <button type="button" className={main} onClick={() => { addPrinted(asking); setAsking(null); }}>{t("askYes")}</button>
          <button type="button" className={quiet} onClick={() => setAsking(null)}>{t("askNo")}</button>
        </div>
      )}

      {orders.length > 0 && heights === null ? <p className="rounded-2xl bg-white p-8 text-center text-plum-500">{t("loading")}</p>
        : sheets.length === 0 ? <p className="rounded-2xl bg-white p-8 text-center text-plum-500">{t("empty")}</p> : (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl font-bold">{t("waiting", { n: waiting.length, sheets: sheets.length })}</h2>
              {sheets.length > 1 && <button type="button" className={main} onClick={() => print(sheets, true)}>🖨 {t("printAll")}</button>}
            </div>
            <ul className="grid gap-4 lg:grid-cols-2">
              {sheets.map((s, n) => {
                const ids = sheetIds(s);
                return (
                  <li key={ids[0]} className="flex flex-wrap content-start gap-4 rounded-2xl bg-white p-4">
                    <div className="relative shrink-0 overflow-hidden border border-plum/20" style={{ width: `${SHEET.width * PREVIEW}mm`, height: `${SHEET.height * PREVIEW}mm` }}>
                      <div dir={locale === "ar" ? "rtl" : "ltr"} className="absolute top-0" style={{ insetInlineStart: 0, transform: `scale(${PREVIEW})`, transformOrigin: locale === "ar" ? "top right" : "top left" }}><SheetPage sheet={s} byId={byId} shopPhone={shopPhone} lang={lang} /></div>
                    </div>
                    <div className="min-w-48 flex-1 space-y-3">
                      <div><h3 className="font-bold">{t("sheet", { n: n + 1 })} · {t("count", { n: ids.length })}</h3><p className="text-sm text-plum-500">{range(ids)}</p></div>
                      <button type="button" className={main} onClick={() => print([s], true)}>🖨 {t("print")}</button>
                      <ul className="space-y-1 text-xs">{ids.map((id) => { const o = byId.get(id)!; return <li key={id}><b dir="ltr">{o.order_number}</b> · {o.customer_name}<br /><span className="text-plum-500">{receiptDate(o.created_at, locale)}</span></li>; })}</ul>
                      <button type="button" className="text-xs underline underline-offset-4" onClick={() => addPrinted([ids])}>{t("markDone")}</button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

      {history.length > 0 && heights !== null && (
        <section className="space-y-3">
          <h2 className="text-xl font-bold">{t("history")}</h2>
          <ul className="divide-y divide-plum/10 rounded-2xl bg-white px-4">
            {history.map((b) => (
              <li key={b.at + b.ids[0]} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div><p className="font-semibold">{t("printedAt", { date: receiptDate(b.at, locale) })} · {t("count", { n: b.ids.length })}</p><p dir="ltr" className="text-start text-xs text-plum-500">{b.ids.map((id) => byId.get(id)?.order_number).filter(Boolean).join(", ")}</p></div>
                <div className="flex gap-2"><button type="button" className={quiet} onClick={() => print(pack(b.ids), false)}>{t("again")}</button><button type="button" className={quiet} onClick={() => removePrinted(b)}>{t("undo")}</button></div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
