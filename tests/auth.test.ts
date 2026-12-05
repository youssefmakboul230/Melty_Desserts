import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { safeRedirectPath } = await import("../src/server/auth");
import { canTransition, initialStatus, isTerminal, nextStatuses } from "../src/lib/order-status";

describe("safeRedirectPath (open-redirect protection)", () => {
  it.each(["/admin", "/en/admin?tab=1", "/ar/admin/orders"])("allows %s", (p) => expect(safeRedirectPath(p, "/x")).toBe(p));
  it.each(["//evil.com", "https://evil.com", "/\\evil.com", "javascript:alert(1)", "", null, undefined, "/ok\r\nSet-Cookie: x=1", "admin"])(
    "rejects %s", (p) => expect(safeRedirectPath(p as string, "/x")).toBe("/x"));
});

describe("order status rules", () => {
  it("COD starts CONFIRMED, InstaPay starts AWAITING_PAYMENT", () => {
    expect(initialStatus("COD")).toBe("CONFIRMED");
    expect(initialStatus("INSTAPAY")).toBe("AWAITING_PAYMENT");
  });
  it("InstaPay cannot jump from awaiting payment to confirmed", () => {
    expect(canTransition("AWAITING_PAYMENT", "CONFIRMED")).toBe(false);
    expect(canTransition("AWAITING_PAYMENT", "PREPARING")).toBe(false);
    expect(canTransition("AWAITING_PAYMENT_VERIFICATION", "CONFIRMED")).toBe(true);
  });
  it("terminal states have no exits; every non-terminal state can be cancelled", () => {
    expect(isTerminal("DELIVERED")).toBe(true);
    expect(isTerminal("CANCELLED")).toBe(true);
    for (const s of ["AWAITING_PAYMENT", "AWAITING_PAYMENT_VERIFICATION", "CONFIRMED", "PREPARING", "READY_FOR_DELIVERY", "OUT_FOR_DELIVERY"] as const)
      expect(nextStatuses(s)).toContain("CANCELLED");
  });
});
