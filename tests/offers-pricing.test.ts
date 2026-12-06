import { describe, expect, it } from "vitest";
import { discountPercent, isOnSale, priceAfterOffer, unitPrice } from "@/lib/store/pricing";

// Mirrors the database rule (public.compute_quote / offer_percent): the best of list price, size sale price and the best offer.
describe("storefront price with offers", () => {
  it("applies a percentage and rounds half up to the piaster like the database", () => {
    expect(priceAfterOffer(100, 50)).toBe(50);
    expect(priceAfterOffer(99.99, 33)).toBe(66.99);
    expect(priceAfterOffer(10.05, 50)).toBe(5.03);   // 5.025 -> 5.03 (Postgres rounds half away from zero)
    expect(priceAfterOffer(100, 0)).toBe(100);
  });
  it("takes the best of sale price and offer; offers never stack", () => {
    expect(unitPrice({ price: 100, salePrice: 60, offerPercent: 10 })).toBe(60);
    expect(unitPrice({ price: 100, salePrice: 60, offerPercent: 50 })).toBe(50);
    expect(unitPrice({ price: 100, salePrice: null, offerPercent: 25 })).toBe(75);
    expect(unitPrice({ price: 100, salePrice: null })).toBe(100);
  });
  it("shows the badge for an offer", () => {
    const v = { price: 200, salePrice: null, offerPercent: 50 };
    expect(isOnSale(v)).toBe(true);
    expect(discountPercent(v)).toBe(50);
    expect(isOnSale({ price: 200, salePrice: null })).toBe(false);
  });
});
