import { fromCents, toCents } from "./money";

export type PricedVariant = { price: number; salePrice: number | null; offerPercent?: number };

/** List price reduced by an offer percentage, rounded to whole piasters exactly like the database does (round half up). */
export const priceAfterOffer = (price: number, percent: number): number => {
  if (!(percent > 0)) return price;
  const bp = Math.round(percent * 100);                       // percent has at most 2 decimals
  return fromCents(Math.round((toCents(price) * (10000 - bp)) / 10000));
};

/** The price a customer pays for one unit: the best of the list price, the size's own sale price and the best offer (offers never stack). */
export const unitPrice = (v: PricedVariant): number => {
  const sale = v.salePrice != null && v.salePrice >= 0 && v.salePrice < v.price ? v.salePrice : v.price;
  return Math.min(sale, priceAfterOffer(v.price, v.offerPercent ?? 0));
};

export const isOnSale = (v: PricedVariant): boolean => unitPrice(v) < v.price;

export const discountPercent = (v: PricedVariant): number =>
  isOnSale(v) ? Math.round((1 - toCents(unitPrice(v)) / toCents(v.price)) * 100) : 0;

export const lineTotal = (unit: number, qty: number): number => fromCents(toCents(unit) * qty);

export const subtotal = (lines: { unit: number; qty: number }[]): number =>
  fromCents(lines.reduce((sum, l) => sum + toCents(l.unit) * l.qty, 0));
