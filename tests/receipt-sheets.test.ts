import { describe, expect, it } from "vitest";
import { COLUMN_H, packSheets, parseBatches, printedIds, SHEET, sheetIds } from "@/lib/admin/receipt-sheets";

const make = (...h: number[]) => h.map((height, i) => ({ id: `o${i}`, height }));

describe("receipts on A4 sheets", () => {
  it("fits several short receipts per column and fewer long ones", () => {
    expect(packSheets(make(...Array(9).fill(90))).map((s) => sheetIds(s).length)).toEqual([9]);
    expect(packSheets(make(...Array(4).fill(200))).map((s) => sheetIds(s).length)).toEqual([3, 1]);
  });
  it("never overfills a column and never loses or repeats a receipt", () => {
    const items = make(...Array.from({ length: 120 }, (_, i) => 55 + ((i * 37) % 190)));
    const h = new Map(items.map((i) => [i.id, i.height]));
    const sheets = packSheets(items);
    for (const col of sheets.flat()) expect(col.reduce((a, p) => a + h.get(p.id)! * p.scale, 0) + Math.max(0, col.length - 1) * SHEET.gap).toBeLessThanOrEqual(COLUMN_H + 0.01);
    expect(sheets.flatMap(sheetIds).sort()).toEqual(items.map((i) => i.id).sort());
  });
  it("a new order does not move the others, and printing a sheet leaves the other sheets as they are", () => {
    const items = make(...Array.from({ length: 40 }, (_, i) => 60 + ((i * 53) % 150)));
    const all = packSheets(items);
    const pos = (s: ReturnType<typeof packSheets>) => new Map(s.flatMap((sh, a) => sh.flatMap((c, b) => c.map((p, d) => [p.id, `${a}/${b}/${d}`] as const))));
    const before = pos(packSheets(items.slice(0, -1)));
    for (const [id, p] of before) expect(pos(all).get(id)).toBe(p);
    const gone = new Set(sheetIds(all[0]));
    expect(packSheets(items.filter((i) => !gone.has(i.id)))).toEqual(all.slice(1));
  });
  it("shrinks a receipt that is taller than the page so nothing is cut off", () => {
    const [[[p]]] = packSheets(make(COLUMN_H * 2));
    expect(p.scale).toBeCloseTo(0.5);
  });
  it("ignores broken saved data", () => {
    expect(parseBatches("{oops")).toEqual([]);
    expect(parseBatches('[{"at":"x","ids":["a"]},{"at":"2026-12-30T10:00:00Z","ids":["a"]},null]')).toEqual([{ at: "2026-12-30T10:00:00Z", ids: ["a"] }]);
  });
  it("an order edited after it was printed waits for printing again, until its new receipt is printed", () => {
    const orders = [{ id: "a", editedAt: "2026-12-31T17:00:00.5+00:00" }, { id: "b", editedAt: null }, { id: "c", editedAt: null }];
    const old = { at: "2026-12-31T16:00:00.000Z", ids: ["a", "b"] };
    expect([...printedIds([old], orders)]).toEqual(["b"]);
    expect([...printedIds([{ at: "2026-12-31T17:05:00.000Z", ids: ["a"] }, old], orders)]).toEqual(["a", "b"]);
  });
});
