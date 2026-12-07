"use client";
import { useEffect } from "react";
import { rememberOrder } from "./order-refs";

/** Keeps the private link of this order on this device, so the next checkout can offer the loyalty points. */
export function RememberOrder({ number, token }: { number: string; token: string }) {
  useEffect(() => rememberOrder({ number, token }), [number, token]);
  return null;
}
