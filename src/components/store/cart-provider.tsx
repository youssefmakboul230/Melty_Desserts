"use client";
import { createContext, useCallback, useContext, useMemo, useState, useSyncExternalStore } from "react";
import { addItem, countItems, removeItem, setQty, type CartItem } from "@/lib/store/cart-core";
import { getCartServerSnapshot, getCartSnapshot, subscribeCart, writeCart } from "./cart-store";

type CartApi = {
  items: CartItem[]; count: number; ready: boolean; lastAdded: number;
  add: (variantId: string, qty?: number, maxQty?: number, picks?: string[]) => void;
  setQuantity: (key: string, qty: number, maxQty?: number) => void;
  remove: (key: string) => void; clear: () => void;
};
const Ctx = createContext<CartApi | null>(null);
const subscribeNoop = () => () => {};

/** Client cart: only {variantId, qty} is stored. Prices always come from the server. */
export function CartProvider({ children }: { children: React.ReactNode }) {
  const items = useSyncExternalStore(subscribeCart, getCartSnapshot, getCartServerSnapshot);
  const ready = useSyncExternalStore(subscribeNoop, () => true, () => false);   // false on the server / during hydration
  const [lastAdded, setLastAdded] = useState(0);

  const add = useCallback((id: string, qty = 1, max?: number, picks?: string[]) => { writeCart(addItem(getCartSnapshot(), id, qty, max, picks)); setLastAdded(Date.now()); }, []);
  const setQuantity = useCallback((id: string, qty: number, max?: number) => writeCart(setQty(getCartSnapshot(), id, qty, max)), []);
  const remove = useCallback((id: string) => writeCart(removeItem(getCartSnapshot(), id)), []);
  const clear = useCallback(() => writeCart([]), []);
  const value = useMemo(() => ({ items, count: countItems(items), ready, lastAdded, add, setQuantity, remove, clear }), [items, ready, lastAdded, add, setQuantity, remove, clear]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCart() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useCart must be used inside <CartProvider>");
  return v;
}
