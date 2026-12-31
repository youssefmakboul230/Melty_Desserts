import { z } from "zod";

/** Items can change until delivery; an InstaPay order only before the customer has transferred money (same rule as the database). */
export const canEditItems = (o: { status: string; payment_method: string }): boolean =>
  o.status !== "CANCELLED" && o.status !== "DELIVERED" && !(o.payment_method === "INSTAPAY" && o.status !== "AWAITING_PAYMENT");

export const editOrderSchema = z.object({
  id: z.uuid(),
  seen: z.string().max(40).refine((v) => !Number.isNaN(Date.parse(v))),
  items: z.array(z.object({ itemId: z.uuid(), qty: z.number().int().min(0).max(99) })).max(100),
  add: z.array(z.object({ variantId: z.uuid(), qty: z.number().int().min(1).max(99), picks: z.array(z.uuid()).max(100).optional() })).max(50),
});
export type EditOrderInput = z.infer<typeof editOrderSchema>;

export const EDIT_ERRORS = ["forbidden", "invalid", "stock", "unavailable", "changed", "locked", "empty", "nochange", "amount", "failed"] as const;
export type EditError = (typeof EDIT_ERRORS)[number];

export function editError(message: string, details?: string | null): EditError {
  if (/ORDER_ISSUES/.test(message)) return /INSUFFICIENT_STOCK/.test(details ?? "") ? "stock" : "unavailable";
  if (/ORDER_CHANGED|ORDER_NOT_FOUND/.test(message)) return "changed";
  if (/ORDER_LOCKED/.test(message)) return "locked";
  if (/EMPTY_ORDER/.test(message)) return "empty";
  if (/NO_CHANGE/.test(message)) return "nochange";
  if (/INVALID_AMOUNT/.test(message)) return "amount";
  if (/INVALID_QTY/.test(message)) return "invalid";
  if (/not allowed|permission/i.test(message)) return "forbidden";
  return "failed";
}
