/**
 * Cart state is only {variantId, qty}. Prices are NEVER stored client-side: they are looked up on the server
 * each time the cart is shown, and re-validated again at checkout (Milestone 4).
 */
export type CartItem = { variantId: string; qty: number };

export const MAX_QTY = 99;
export const MAX_LINES = 50;
export const CART_STORAGE_KEY = "melty.cart.v1";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

export const clampQty = (qty: number, max = MAX_QTY): number => {
  if (!Number.isFinite(qty)) return 1;
  return Math.min(Math.max(Math.trunc(qty), 1), Math.min(max, MAX_QTY));
};

export function addItem(items: CartItem[], variantId: string, qty = 1, maxQty = MAX_QTY): CartItem[] {
  if (!isUuid(variantId)) return items;
  const existing = items.find((i) => i.variantId === variantId);
  if (existing) return items.map((i) => (i === existing ? { ...i, qty: clampQty(i.qty + qty, maxQty) } : i));
  if (items.length >= MAX_LINES) return items;
  return [...items, { variantId, qty: clampQty(qty, maxQty) }];
}

export function setQty(items: CartItem[], variantId: string, qty: number, maxQty = MAX_QTY): CartItem[] {
  if (qty <= 0) return removeItem(items, variantId);
  return items.map((i) => (i.variantId === variantId ? { ...i, qty: clampQty(qty, maxQty) } : i));
}

export const removeItem = (items: CartItem[], variantId: string): CartItem[] => items.filter((i) => i.variantId !== variantId);

export const countItems = (items: CartItem[]): number => items.reduce((n, i) => n + i.qty, 0);

/** Defensive parse of whatever is in localStorage (it is user-controlled input). */
export function parseStoredCart(raw: string | null): CartItem[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    const seen = new Set<string>();
    const out: CartItem[] = [];
    for (const row of data) {
      if (!row || typeof row !== "object") continue;
      const { variantId, qty } = row as Record<string, unknown>;
      if (!isUuid(variantId) || typeof qty !== "number" || seen.has(variantId)) continue;
      seen.add(variantId);
      out.push({ variantId, qty: clampQty(qty) });
      if (out.length >= MAX_LINES) break;
    }
    return out;
  } catch {
    return [];
  }
}
