/**
 * Cart state is only {variantId, qty}. Prices are NEVER stored client-side: they are looked up on the server
 * each time the cart is shown, and re-validated again at checkout (Milestone 4).
 */
export type CartItem = { variantId: string; qty: number; picks?: string[] };

/** One cart line = one size, or one filling of a mix box. For ordinary lines the key is just the size. */
export const lineKey = (i: { variantId: string; picks?: string[] }): string => (i.picks?.length ? `${i.variantId}:${i.picks.join(",")}` : i.variantId);
const cleanPicks = (v: unknown): string[] | undefined => (Array.isArray(v) && v.length > 0 && v.length <= 100 && v.every(isUuid) ? [...(v as string[])].sort() : undefined);

export const MAX_QTY = 99;
export const MAX_LINES = 50;
export const CART_STORAGE_KEY = "melty.cart.v1";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

export const clampQty = (qty: number, max = MAX_QTY): number => {
  if (!Number.isFinite(qty)) return 1;
  return Math.min(Math.max(Math.trunc(qty), 1), Math.min(max, MAX_QTY));
};

export function addItem(items: CartItem[], variantId: string, qty = 1, maxQty = MAX_QTY, picks?: string[]): CartItem[] {
  if (!isUuid(variantId)) return items;
  const chosen = cleanPicks(picks);
  const key = lineKey({ variantId, picks: chosen });
  const existing = items.find((i) => lineKey(i) === key);
  if (existing) return items.map((i) => (i === existing ? { ...i, qty: clampQty(i.qty + qty, maxQty) } : i));
  if (items.length >= MAX_LINES) return items;
  return [...items, { variantId, qty: clampQty(qty, maxQty), ...(chosen ? { picks: chosen } : {}) }];
}

export function setQty(items: CartItem[], key: string, qty: number, maxQty = MAX_QTY): CartItem[] {
  if (qty <= 0) return removeItem(items, key);
  return items.map((i) => (lineKey(i) === key ? { ...i, qty: clampQty(qty, maxQty) } : i));
}

export const removeItem = (items: CartItem[], key: string): CartItem[] => items.filter((i) => lineKey(i) !== key);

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
      const { variantId, qty, picks } = row as Record<string, unknown>;
      if (!isUuid(variantId) || typeof qty !== "number") continue;
      const chosen = cleanPicks(picks);
      const key = lineKey({ variantId, picks: chosen });
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ variantId, qty: clampQty(qty), ...(chosen ? { picks: chosen } : {}) });
      if (out.length >= MAX_LINES) break;
    }
    return out;
  } catch {
    return [];
  }
}
