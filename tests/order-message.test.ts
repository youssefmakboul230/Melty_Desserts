import { describe, expect, it } from "vitest";
import { orderMessages, type OrderMessageInput } from "@/lib/order-message";
import { formatMoney } from "@/lib/store/money";

const order: OrderMessageInput = {
  number: "MD-10050", name: "Mona", status: "CONFIRMED", paymentMethod: "COD",
  items: [{ nameAr: "براونيز", nameEn: "Brownies", label: "6", qty: 2, total: 200 }, { nameAr: "ميلك ألموند", nameEn: "Milk Almond", label: null, qty: 1, total: 250.5 }],
  deliveryFee: 30, discount: 0, total: 480.5, link: (l) => `https://x.test/${l}/order/MD-10050?t=abc`,
};

describe("order message for manual sending", () => {
  it("gives a separate Arabic and English message, each with the order, the purple heart and its own link", () => {
    const { ar, en } = orderMessages(order)!;
    expect(ar).toContain("تم تأكيد أوردرك رقم MD-10050");
    expect(ar).toContain(`• براونيز (6) × 2: ${formatMoney(200, "ar")}\n• ميلك ألموند × 1: ${formatMoney(250.5, "ar")}\n`);
    expect(ar).toContain("/ar/order/MD-10050");
    expect(en).toContain("order MD-10050 is confirmed");
    expect(en).toContain(`• Brownies (6) × 2: ${formatMoney(200, "en")}\n• Milk Almond × 1: ${formatMoney(250.5, "en")}\n`);
    expect(en).toContain("/en/order/MD-10050");
    expect(ar).toContain("💜");
    expect(en).toContain("💜");
    expect(ar).not.toContain("الخصم");
    expect(ar).not.toContain("/en/order/");
    expect(ar).not.toContain("is confirmed");
    expect(en).not.toMatch(/[\u0600-\u06FF]/);
  });

  it("lists what is in a box one kind per line", () => {
    const { ar } = orderMessages({ ...order, items: [{ nameAr: "بوكس ميكس", nameEn: "Mix Box", label: "علبة ١٢ قطعة · قلوب دارك – لوز ×2، ورد ميلك – بندق ×1", qty: 2, total: 416 }] })!;
    expect(ar).toContain(`• بوكس ميكس (علبة ١٢ قطعة) × 2: ${formatMoney(416, "ar")}\n  في كل واحد:\n  - 2 × قلوب دارك – لوز\n  - 1 × ورد ميلك – بندق\n`);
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
