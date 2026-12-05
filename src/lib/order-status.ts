/**
 * Order status machine, mirrored from the database trigger `orders_before_update` for UI/validation use.
 * The DATABASE is authoritative (tests/db/status-machine.test.ts proves the two agree); this never grants anything.
 */
export const ORDER_STATUSES = [
  "AWAITING_PAYMENT", "AWAITING_PAYMENT_VERIFICATION", "CONFIRMED", "PREPARING",
  "READY_FOR_DELIVERY", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_METHODS = ["COD", "INSTAPAY"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

const NEXT: Record<OrderStatus, readonly OrderStatus[]> = {
  AWAITING_PAYMENT: ["AWAITING_PAYMENT_VERIFICATION", "CANCELLED"],
  AWAITING_PAYMENT_VERIFICATION: ["CONFIRMED", "AWAITING_PAYMENT", "CANCELLED"],
  CONFIRMED: ["PREPARING", "CANCELLED"],
  PREPARING: ["READY_FOR_DELIVERY", "CANCELLED"],
  READY_FOR_DELIVERY: ["OUT_FOR_DELIVERY", "CANCELLED"],
  OUT_FOR_DELIVERY: ["DELIVERED", "CANCELLED"],
  DELIVERED: [],
  CANCELLED: [],
};

export const nextStatuses = (from: OrderStatus): readonly OrderStatus[] => NEXT[from];
export const canTransition = (from: OrderStatus, to: OrderStatus) => NEXT[from].includes(to);
export const isTerminal = (s: OrderStatus) => NEXT[s].length === 0;

/** Initial status for a newly placed order. COD is confirmed immediately; InstaPay waits for payment. */
export const initialStatus = (m: PaymentMethod): OrderStatus => (m === "COD" ? "CONFIRMED" : "AWAITING_PAYMENT");
