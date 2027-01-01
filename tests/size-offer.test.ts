import { describe, expect, it } from "vitest";
import { initialVariant, savingOf, showsSavings } from "@/lib/store/size-offer";

const v = (sku: string, inStock = true) => ({ sku, priced: true, stock: { inStock } });
describe("size selected when a product page opens", () => {
  it("is the pushed size when it can be bought", () => expect(initialVariant([v("MD-COOKIE-POPS-S"), v("MD-COOKIE-POPS-M"), v("MD-COOKIE-POPS-L")]).sku).toBe("MD-COOKIE-POPS-L"));
  it("falls back to the first size in stock", () => expect(initialVariant([v("MD-COOKIE-POPS-S", false), v("MD-COOKIE-POPS-M"), v("MD-COOKIE-POPS-L", false)]).sku).toBe("MD-COOKIE-POPS-M"));
  it("stays the first size for other products, even when all are sold out", () => { expect(initialVariant([v("A"), v("B")]).sku).toBe("A"); expect(initialVariant([v("A", false), v("B", false)]).sku).toBe("A"); });
});
describe("the saving shown on a size", () => {
  it("stays on cookie pops while the large size is stopped, and off other products", () => {
    expect(showsSavings([v("MD-COOKIE-POPS-S"), v("MD-COOKIE-POPS-M")])).toBe(true);
    expect(showsSavings([v("A"), v("B")])).toBe(false);
  });
  it("is the real difference while an offer runs, and nothing without one", () => {
    expect([[90, 72], [155, 124], [240, 192]].map(([price, unit]) => savingOf({ price, unit, onSale: true }))).toEqual([18, 31, 48]);
    expect(savingOf({ price: 90, unit: 90, onSale: false })).toBe(0);
  });
});
