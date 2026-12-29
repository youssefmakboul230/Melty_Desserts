import { describe, expect, it } from "vitest";
import { orderMessages, type OrderMessageInput } from "@/lib/order-message";

const order: OrderMessageInput = {
  number: "MD-10050", name: "Mona", status: "CONFIRMED", paymentMethod: "COD",
  items: [{ nameAr: "براونيز", nameEn: "Brownies", label: "6", qty: 2 }],
  deliveryFee: 30, discount: 0, total: 230, link: (l) => `https://x.test/${l}/order/MD-10050?t=abc`,
};

describe("order message for manual sending", () => {
  it("gives a separate Arabic and English message, each with the order, the purple heart and its own link", () => {
    const { ar, en } = orderMessages(order)!;
    expect(ar).toContain("تم تأكيد أوردرك رقم MD-10050");
    expect(ar).toContain("• براونيز (6) × 2");
    expect(ar).toContain("/ar/order/MD-10050");
    expect(en).toContain("order MD-10050 is confirmed");
    expect(en).toContain("• Brownies (6) × 2");
    expect(en).toContain("/en/order/MD-10050");
    expect(ar).toContain("💜");
    expect(en).toContain("💜");
    expect(ar).not.toContain("الخصم");
    expect(ar).not.toContain("/en/order/");
    expect(ar).not.toContain("is confirmed");
    expect(en).not.toMatch(/[\u0600-\u06FF]/);
  });

  it("never says confirmed while InstaPay is unpaid or unchecked", () => {
    for (const status of ["AWAITING_PAYMENT", "AWAITING_PAYMENT_VERIFICATION"]) {
      const { ar, en } = orderMessages({ ...order, status, paymentMethod: "INSTAPAY" })!;
      expect(ar).not.toContain("تم تأكيد");
      expect(en).not.toContain("is confirmed.");
    }
  });

  it("shows a discount when there is one and nothing for a cancelled order", () => {
    const { ar, en } = orderMessages({ ...order, discount: 20 })!;
    expect(ar).toContain("الخصم");
    expect(en).toContain("Discount");
    expect(orderMessages({ ...order, status: "CANCELLED" })).toBeNull();
  });
});
