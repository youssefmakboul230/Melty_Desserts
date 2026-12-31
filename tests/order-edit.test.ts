import { describe, expect, it } from "vitest";
import { canEditItems, editError, editOrderSchema, EDIT_ERRORS } from "@/lib/admin/order-edit";
import ar from "../messages/ar.json";
import en from "../messages/en.json";

describe("editing an order's items", () => {
  it("is open until delivery, and for InstaPay only before the transfer", () => {
    for (const status of ["CONFIRMED", "PREPARING", "READY_FOR_DELIVERY", "OUT_FOR_DELIVERY"]) {
      expect(canEditItems({ status, payment_method: "COD" })).toBe(true);
      expect(canEditItems({ status, payment_method: "INSTAPAY" })).toBe(false);
    }
    expect(canEditItems({ status: "AWAITING_PAYMENT", payment_method: "INSTAPAY" })).toBe(true);
    for (const status of ["DELIVERED", "CANCELLED"]) expect(canEditItems({ status, payment_method: "COD" })).toBe(false);
  });
  it("tells stock problems from unavailable products, and every error has a text in both languages", () => {
    expect(editError("ORDER_ISSUES", '[{"code":"INSUFFICIENT_STOCK"}]')).toBe("stock");
    expect(editError("ORDER_ISSUES", '[{"code":"UNAVAILABLE"}]')).toBe("unavailable");
    expect(editError("ORDER_CHANGED")).toBe("changed");
    expect(editError("boom")).toBe("failed");
    for (const m of [ar, en]) expect(Object.keys(m.Admin.editOrder.errors).sort()).toEqual([...EDIT_ERRORS].sort());
  });
  it("accepts the database's own timestamp and refuses bad quantities", () => {
    const id = "306724f5-c2a2-4725-aa82-dc71dc74bf3a";
    const ok = { id, seen: "2026-12-31T15:36:33.420403+00:00", items: [{ itemId: id, qty: 2 }], add: [] };
    expect(editOrderSchema.safeParse(ok).success).toBe(true);
    for (const qty of [-1, 1.5, 100]) expect(editOrderSchema.safeParse({ ...ok, items: [{ itemId: id, qty }] }).success).toBe(false);
  });
});
