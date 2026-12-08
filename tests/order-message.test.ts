import { describe, expect, it } from "vitest";
import { orderMessage, type OrderMessageInput } from "@/lib/order-message";

const order: OrderMessageInput = {
  number: "MD-10050", name: "Mona", status: "CONFIRMED", paymentMethod: "COD",
  items: [{ nameAr: "براونيز", nameEn: "Brownies", label: "6", qty: 2 }],
  deliveryFee: 30, discount: 0, total: 230, link: (l) => `https://x.test/${l}/order/MD-10050?t=abc`,
};

describe("order message for manual sending", () => {
  it("has Arabic then English, the order, the purple heart and each language's link", () => {
    const m = orderMessage(order)!;
    const [ar, en] = m.split("———");
    expect(ar).toContain("تم تأكيد أوردرك رقم MD-10050");
    expect(ar).toContain("• براونيز (6) × 2");
    expect(ar).toContain("/ar/order/MD-10050");
    expect(en).toContain("order MD-10050 is confirmed");
    expect(en).toContain("• Brownies (6) × 2");
    expect(en).toContain("/en/order/MD-10050");
    expect(m).toContain("💜");
    expect(m).not.toContain("الخصم");
  });

  it("never says confirmed while InstaPay is unpaid or unchecked", () => {
    for (const status of ["AWAITING_PAYMENT", "AWAITING_PAYMENT_VERIFICATION"]) {
      const m = orderMessage({ ...order, status, paymentMethod: "INSTAPAY" })!;
      expect(m).not.toContain("تم تأكيد");
      expect(m).not.toContain("is confirmed.");
    }
  });

  it("shows a discount when there is one and nothing for a cancelled order", () => {
    expect(orderMessage({ ...order, discount: 20 })).toContain("Discount");
    expect(orderMessage({ ...order, status: "CANCELLED" })).toBeNull();
  });
});
