import { fromCents, toCents } from "./money";

/** How far a cart is from free delivery. Both sides are the products after offers, before codes and delivery, as the database counts them. */
export function freeDeliveryProgress(subtotal: number, freeFrom: number): { reached: boolean; remaining: number; percent: number } {
  const left = Math.max(0, toCents(freeFrom) - toCents(subtotal));
  return { reached: left === 0, remaining: fromCents(left), percent: left === 0 ? 100 : Math.max(0, Math.floor((subtotal / freeFrom) * 100)) };
}
