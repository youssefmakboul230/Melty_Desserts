import { describe, expect, it } from "vitest";
import { addItem, clampQty, countItems, lineKey, MAX_LINES, MAX_QTY, parseStoredCart, removeItem, setQty } from "../src/lib/store/cart-core";
import { formatMoney, toCents } from "../src/lib/store/money";
import { discountPercent, isOnSale, lineTotal, subtotal, unitPrice } from "../src/lib/store/pricing";
import { filterAndSort, mixVariety, normalizeText, paginate, parseSort, type Listable } from "../src/lib/store/search";

const A = "00000000-0000-4000-8000-000000000001";
const B = "00000000-0000-4000-8000-000000000002";

describe("pricing", () => {
  it("uses the sale price only when it is a genuine discount", () => {
    expect(unitPrice({ price: 100, salePrice: 80 })).toBe(80);
    expect(unitPrice({ price: 100, salePrice: null })).toBe(100);
    expect(unitPrice({ price: 100, salePrice: 100 })).toBe(100);
    expect(unitPrice({ price: 100, salePrice: 120 })).toBe(100); // a "sale" above list price is ignored
    expect(unitPrice({ price: 100, salePrice: -5 })).toBe(100);
  });
  it("computes discount percentages", () => {
    expect(discountPercent({ price: 340, salePrice: 299 })).toBe(12);
    expect(discountPercent({ price: 100, salePrice: null })).toBe(0);
    expect(isOnSale({ price: 100, salePrice: 99.99 })).toBe(true);
  });
  it("never drifts on decimals (integer piaster math)", () => {
    expect(lineTotal(0.1, 3)).toBe(0.3);
    expect(subtotal([{ unit: 19.99, qty: 3 }, { unit: 0.1, qty: 2 }])).toBe(60.17);
    expect(toCents(0.29)).toBe(29); // 0.29 * 100 === 28.999999999999996 in floating point
    expect(toCents(19.99)).toBe(1999);
  });
  it("formats EGP in both languages", () => {
    expect(formatMoney(180, "en")).toMatch(/180/);
    expect(formatMoney(180, "en")).toMatch(/EGP/);
    expect(formatMoney(180.5, "en")).toMatch(/180\.50/);
    expect(formatMoney(180, "ar")).toMatch(/١٨٠/);
  });
});

describe("cart state", () => {
  it("adds, merges and clamps quantities", () => {
    let c = addItem([], A, 2);
    c = addItem(c, A, 3);
    expect(c).toEqual([{ variantId: A, qty: 5 }]);
    expect(addItem(c, A, 500)[0].qty).toBe(MAX_QTY);
    expect(addItem([], A, 10, 4)[0].qty).toBe(4); // capped by available stock
  });
  it("ignores invalid variant ids and caps the number of lines", () => {
    expect(addItem([], "not-a-uuid")).toEqual([]);
    expect(addItem([], "'; drop table orders; --")).toEqual([]);
    let c: ReturnType<typeof addItem> = [];
    for (let i = 0; i < MAX_LINES + 5; i++) c = addItem(c, `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
    expect(c.length).toBe(MAX_LINES);
  });
  it("sets, removes and counts", () => {
    let c = addItem(addItem([], A, 2), B, 1);
    expect(countItems(c)).toBe(3);
    c = setQty(c, A, 7);
    expect(c.find((i) => i.variantId === A)?.qty).toBe(7);
    c = setQty(c, A, 0);
    expect(c.map((i) => i.variantId)).toEqual([B]);
    expect(removeItem(c, B)).toEqual([]);
  });
  it("clampQty handles garbage", () => {
    expect(clampQty(NaN)).toBe(1);
    expect(clampQty(-3)).toBe(1);
    expect(clampQty(2.9)).toBe(2);
    expect(clampQty(Infinity)).toBe(1);
  });
  it("parseStoredCart survives tampered localStorage", () => {
    expect(parseStoredCart(null)).toEqual([]);
    expect(parseStoredCart("{not json")).toEqual([]);
    expect(parseStoredCart('{"a":1}')).toEqual([]);
    expect(parseStoredCart(JSON.stringify([{ variantId: A, qty: 2 }, { variantId: A, qty: 9 }, { variantId: "x", qty: 1 }, { variantId: B, qty: 9999 }, null, { qty: 1 }, { variantId: B, qty: "5" }])))
      .toEqual([{ variantId: A, qty: 2 }, { variantId: B, qty: MAX_QTY }]);
  });
  it("keeps two fillings of one mix box apart, whatever order the pieces were chosen in", () => {
    const x = "00000000-0000-4000-8000-0000000000a1";
    const y = "00000000-0000-4000-8000-0000000000a2";
    let c = addItem([], A, 1, MAX_QTY, [y, x]);
    c = addItem(c, A, 1, MAX_QTY, [x, y]);
    c = addItem(c, A, 1, MAX_QTY, [x, x]);
    expect(c.map((i) => i.qty)).toEqual([2, 1]);
    expect(parseStoredCart(JSON.stringify(c))).toEqual(c);
    expect(removeItem(c, lineKey(c[0]))).toEqual([c[1]]);
  });
  it("does not store prices", () => {
    expect(Object.keys(addItem([], A, 1)[0]).sort()).toEqual(["qty", "variantId"]);
  });
});

describe("search and listing", () => {
  const mk = (name: string, extra: Partial<Listable> = {}): Listable => ({
    name, displayOrder: 0, createdAt: "2026-01-01", fromPrice: 100, onSale: false, categoryIds: [], searchText: name, ...extra,
  });
  const items = [
    mk("Dark Chocolate Hearts", { displayOrder: 2, fromPrice: 180, categoryIds: ["c1"], createdAt: "2026-02-01" }),
    mk("Gift Box", { displayOrder: 1, fromPrice: 420, categoryIds: ["c2"], onSale: true, createdAt: "2026-03-01" }),
    mk("قلوب الشوكولاتة الداكنة", { displayOrder: 3, fromPrice: 150, categoryIds: ["c1"], searchText: "قلوب الشوكولاتة الداكنة Dark Hearts", createdAt: "2026-01-15" }),
  ];
  it("normalizes Arabic text so common spelling variants match", () => {
    expect(normalizeText("أَلْوَان")).toBe(normalizeText("الوان"));
    expect(normalizeText("مكسّرات")).toBe(normalizeText("مكسرات"));
    expect(normalizeText("شوكولاتة")).toBe(normalizeText("شوكولاته"));
    expect(normalizeText("  Dark   CHOCOLATE ")).toBe("dark chocolate");
  });
  it("filters by text (either language), category and sale", () => {
    expect(filterAndSort(items, { q: "dark" }).map((p) => p.name)).toHaveLength(2);
    expect(filterAndSort(items, { q: "الشوكولاته" }).map((p) => p.name)).toEqual(["قلوب الشوكولاتة الداكنة"]);
    expect(filterAndSort(items, { categoryId: "c1" })).toHaveLength(2);
    expect(filterAndSort(items, { onSale: true }).map((p) => p.name)).toEqual(["Gift Box"]);
    expect(filterAndSort(items, { q: "nothing" })).toEqual([]);
  });
  it("sorts", () => {
    expect(filterAndSort(items, { sort: "price_asc" }).map((p) => p.fromPrice)).toEqual([150, 180, 420]);
    expect(filterAndSort(items, { sort: "price_desc" }).map((p) => p.fromPrice)).toEqual([420, 180, 150]);
    expect(filterAndSort(items, { sort: "newest" })[0].name).toBe("Gift Box");
    expect(filterAndSort(items, { sort: "featured" })[0].name).toBe("Gift Box");
  });
  it("parseSort rejects unknown values", () => {
    expect(parseSort("price_asc")).toBe("price_asc");
    expect(parseSort("drop table")).toBe("featured");
    expect(parseSort(undefined)).toBe("featured");
  });
  it("paginates and clamps page numbers", () => {
    const list = Array.from({ length: 25 }, (_, i) => i);
    expect(paginate(list, 1, 12).items).toHaveLength(12);
    expect(paginate(list, 3, 12).items).toEqual([24]);
    expect(paginate(list, 99, 12).page).toBe(3);
    expect(paginate(list, -4, 12).page).toBe(1);
    expect(paginate(list, NaN, 12).page).toBe(1);
    expect(paginate([], 1, 12)).toMatchObject({ pages: 1, total: 0 });
  });
});

import { intervalMs, pickSlides } from "../src/lib/store/hero-slides";

describe("hero slider selection", () => {
  const mk = (id: string, o: Partial<{ isFeatured: boolean; isBestSeller: boolean; displayOrder: number; createdAt: string }> = {}) =>
    ({ id, isFeatured: false, isBestSeller: false, displayOrder: 0, createdAt: "2026-01-01", ...o });
  it("uses featured products in display order by default", () => {
    const all = [mk("a"), mk("b", { isFeatured: true, displayOrder: 2 }), mk("c", { isFeatured: true, displayOrder: 1 })];
    expect(pickSlides(all).map((p) => p.id)).toEqual(["c", "b"]);
  });
  it("falls back to best sellers, then newest", () => {
    expect(pickSlides([mk("a"), mk("b", { isBestSeller: true })]).map((p) => p.id)).toEqual(["b"]);
    expect(pickSlides([mk("old", { createdAt: "2026-01-01" }), mk("new", { createdAt: "2026-06-01" })]).map((p) => p.id)).toEqual(["new", "old"]);
  });
  it("manual mode keeps the admin's order and skips unknown or hidden ids", () => {
    const all = [mk("a"), mk("b"), mk("c")];
    expect(pickSlides(all, { mode: "manual", product_ids: ["c", "ghost", "a"] }).map((p) => p.id)).toEqual(["c", "a"]);
    expect(pickSlides(all, { mode: "manual", product_ids: ["ghost"] }).length).toBe(3);   // nothing valid -> automatic
  });
  it("caps the slider at 8 products", () => {
    expect(pickSlides(Array.from({ length: 20 }, (_, i) => mk(String(i), { isFeatured: true, displayOrder: i }))).length).toBe(8);
  });
  it("clamps the interval to 3-10 seconds and defaults to 4", () => {
    expect(intervalMs()).toBe(4000);
    expect(intervalMs({ interval_seconds: 1 })).toBe(3000);
    expect(intervalMs({ interval_seconds: 99 })).toBe(10000);
    expect(intervalMs({ interval_seconds: 5 })).toBe(5000);
    expect(intervalMs({ interval_seconds: Number.NaN })).toBe(4000);
  });
});

describe("mixVariety (first page of the shop)", () => {
  const mk = (name: string, cat: string, shape: string | null, order: number) => ({ name, displayOrder: order, createdAt: "2026-01-01", fromPrice: 10, onSale: false, categoryIds: [cat], searchText: name, shapeId: shape });
  const items = [mk("bar1", "choc", "bar", 1), mk("bar2", "choc", "bar", 2), mk("bar3", "choc", "bar", 3), mk("heart1", "choc", "heart", 4), mk("heart2", "choc", "heart", 5), mk("pop1", "pops", null, 6), mk("candy1", "candy", null, 7)];
  it("deals one from each kind in turn, keeping every product exactly once", () => {
    const out = mixVariety(items).map((p) => p.name);
    expect(out.slice(0, 4)).toEqual(["bar1", "heart1", "pop1", "candy1"]);
    expect([...out].sort()).toEqual(items.map((p) => p.name).sort());
  });
  it("is stable: the same input always gives the same order", () => {
    expect(mixVariety(items).map((p) => p.name)).toEqual(mixVariety([...items].reverse()).map((p) => p.name));
  });
});

describe("pickSlides fallback variety", () => {
  it("mixes categories instead of taking only the newest kind", () => {
    const mk = (id: string, cat: string, createdAt: string) => ({ id, isFeatured: false, isBestSeller: false, displayOrder: 0, createdAt, categoryIds: [cat], images: [1] });
    const all = [mk("b1", "box", "2026-12-18"), mk("b2", "box", "2026-12-17"), mk("b3", "box", "2026-12-16"), mk("j1", "jar", "2026-12-01"), mk("c1", "choc", "2026-11-01")];
    expect(pickSlides(all).map((p) => p.id).slice(0, 3).sort()).toEqual(["b1", "c1", "j1"]);
  });
  it("skips products without a photo when others have one", () => {
    const a = { id: "a", isFeatured: false, isBestSeller: false, displayOrder: 0, createdAt: "2026-02-01", images: [] as unknown[] };
    const b = { id: "b", isFeatured: false, isBestSeller: false, displayOrder: 0, createdAt: "2026-01-01", images: [1] };
    expect(pickSlides([a, b]).map((p) => p.id)).toEqual(["b"]);
  });
});

import { thumbPath } from "../src/lib/store/thumb";
describe("thumbPath", () => {
  it("maps any photo to its small copy next to it", () => {
    expect(thumbPath("abc/def.webp")).toBe("abc/def-s.webp");
    expect(thumbPath("abc/def.PNG")).toBe("abc/def-s.webp");
    expect(thumbPath("https://x.co/storage/v1/object/public/product-images/a/b.jpg")).toBe("https://x.co/storage/v1/object/public/product-images/a/b-s.webp");
  });
});
