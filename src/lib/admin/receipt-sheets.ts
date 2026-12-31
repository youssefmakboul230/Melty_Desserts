/** A4 sheets of small receipts, cut apart by hand. All sizes are in millimetres. */
export const SHEET = { width: 210, height: 297, margin: 8, gap: 3, cols: 3 } as const;
export const RECEIPT_W = Math.floor(((SHEET.width - 2 * SHEET.margin - (SHEET.cols - 1) * SHEET.gap) / SHEET.cols) * 10) / 10;
export const COLUMN_H = SHEET.height - 2 * SHEET.margin;

/** `scale` is below 1 only for a receipt that is taller than a whole page. */
export type Placed = { id: string; scale: number };
export type Sheet = Placed[][];

/**
 * Puts each receipt in the first column with room, oldest first. A new receipt therefore never moves the ones already
 * placed, and printing a sheet doesn't reshuffle the others; small receipts still fill the gaps left on earlier sheets.
 */
export function packSheets(items: readonly { id: string; height: number }[]): Sheet[] {
  const sheets: { cols: Placed[][]; used: number[] }[] = [];
  for (const it of items) {
    const scale = Math.min(1, COLUMN_H / it.height);
    const h = it.height * scale;
    const need = (used: number) => (used === 0 ? h : used + SHEET.gap + h);
    let sheet = sheets.find((s) => s.used.some((u) => need(u) <= COLUMN_H + 0.001));
    if (!sheet) {
      sheet = { cols: Array.from({ length: SHEET.cols }, () => []), used: Array.from({ length: SHEET.cols }, () => 0) };
      sheets.push(sheet);
    }
    const c = sheet.used.findIndex((u) => need(u) <= COLUMN_H + 0.001);
    sheet.cols[c].push({ id: it.id, scale });
    sheet.used[c] = need(sheet.used[c]);
  }
  return sheets.map((s) => s.cols);
}

export const sheetIds = (s: Sheet): string[] => s.flat().map((p) => p.id);

/** One printed sheet: when it was printed and the orders on it. */
export type PrintedBatch = { at: string; ids: string[] };
export const MAX_BATCHES = 500;

/** Orders whose latest version is on paper. An order edited after its sheet was printed needs a new receipt, so it is not "done". */
export function printedIds(batches: readonly PrintedBatch[], orders: readonly { id: string; editedAt: string | null }[]): Set<string> {
  const last = new Map<string, number>();
  for (const b of batches) for (const id of b.ids) last.set(id, Math.max(last.get(id) ?? 0, Date.parse(b.at)));
  return new Set(orders.filter((o) => last.has(o.id) && (!o.editedAt || last.get(o.id)! > Date.parse(o.editedAt))).map((o) => o.id));
}

/** Whatever is in the browser's storage is checked before use; anything odd is dropped. */
export function parseBatches(raw: string | null): PrintedBatch[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v.filter((b): b is PrintedBatch => !!b && typeof b.at === "string" && !Number.isNaN(Date.parse(b.at)) && Array.isArray(b.ids) && b.ids.length > 0 && b.ids.every((i: unknown) => typeof i === "string")).slice(0, MAX_BATCHES);
  } catch {
    return [];
  }
}
