import { fromCents, toCents } from "./money";

export type PricedVariant = { price: number; salePrice: number | null };

/** The price a customer pays for one unit: the sale price when it is a real discount, else the list price. */
export const unitPrice = (v: PricedVariant): number =>
  v.salePrice != null && v.salePrice >= 0 && v.salePrice < v.price ? v.salePrice : v.price;

export const isOnSale = (v: PricedVariant): boolean => unitPrice(v) < v.price;

export const discountPercent = (v: PricedVariant): number =>
  isOnSale(v) ? Math.round((1 - toCents(unitPrice(v)) / toCents(v.price)) * 100) : 0;

export const lineTotal = (unit: number, qty: number): number => fromCents(toCents(unit) * qty);

export const subtotal = (lines: { unit: number; qty: number }[]): number =>
  fromCents(lines.reduce((sum, l) => sum + toCents(l.unit) * l.qty, 0));
