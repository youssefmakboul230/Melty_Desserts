import { CART_STORAGE_KEY, parseStoredCart, type CartItem } from "@/lib/store/cart-core";

/**
 * External store for the cart, backed by localStorage (with an in-memory fallback when storage is blocked).
 * Works with useSyncExternalStore: stable snapshots, cross-tab sync via the `storage` event, same-tab sync via listeners.
 */
const EMPTY: CartItem[] = [];
const listeners = new Set<() => void>();
let cache: { raw: string | null; items: CartItem[] } = { raw: null, items: EMPTY };
let memory: CartItem[] | null = null;   // used only if localStorage is unavailable

const notify = () => listeners.forEach((l) => l());

function read(): CartItem[] {
  if (memory) return memory;
  let raw: string | null = null;
  try { raw = window.localStorage.getItem(CART_STORAGE_KEY); } catch { return cache.items; }
  if (raw !== cache.raw) cache = { raw, items: raw ? parseStoredCart(raw) : EMPTY };
  return cache.items;
}

export const getCartSnapshot = (): CartItem[] => read();
export const getCartServerSnapshot = (): CartItem[] => EMPTY;

export function subscribeCart(cb: () => void): () => void {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => { if (e.key === CART_STORAGE_KEY || e.key === null) cb(); };
  window.addEventListener("storage", onStorage);
  return () => { listeners.delete(cb); window.removeEventListener("storage", onStorage); };
}

export function writeCart(next: CartItem[]): void {
  try {
    window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(next));
    memory = null;
  } catch {
    memory = next;     // storage full/blocked: the cart still works for this session
  }
  notify();
}
