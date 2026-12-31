import { eachText, splitItemLabel } from "@/lib/item-label";
import { formatMoney } from "@/lib/store/money";

export type OrderMessageInput = {
  number: string;
  name: string;
  status: string;
  paymentMethod: string;
  items: { nameAr: string | null; nameEn: string; label: string | null; qty: number; total: number }[];
  deliveryFee: number;
  discount: number;
  total: number;
  /** The customer's order page (details, receipt, InstaPay upload), per language. Null when it cannot be built. */
  link: ((locale: "ar" | "en") => string) | null;
};

const TEXT = {
  ar: {
    hello: (name: string) => `أهلاً ${name} 💜`,
    confirmed: (n: string) => `تم تأكيد أوردرك رقم ${n} من Melty Desserts.`,
    unpaid: (n: string) => `سجّلنا أوردرك رقم ${n} من Melty Desserts، وهيتأكد بعد الدفع بإنستاباي.`,
    checking: (n: string) => `استلمنا صورة التحويل لأوردرك رقم ${n} من Melty Desserts، وبنراجعها.`,
    delivery: "التوصيل", discount: "الخصم", total: "الإجمالي", method: "طريقة الدفع",
    methods: { COD: "كاش عند الاستلام", INSTAPAY: "إنستاباي" } as Record<string, string>,
    details: "تفاصيل الأوردر والفاتورة:",
    pay: "ادفع وارفع صورة التحويل من هنا:",
    thanks: "شكرًا إنك اخترتنا 💜",
  },
  en: {
    hello: (name: string) => `Hi ${name} 💜`,
    confirmed: (n: string) => `Your Melty Desserts order ${n} is confirmed.`,
    unpaid: (n: string) => `We have recorded your Melty Desserts order ${n}. It will be confirmed once you pay by InstaPay.`,
    checking: (n: string) => `We received your transfer screenshot for Melty Desserts order ${n} and are checking it.`,
    delivery: "Delivery", discount: "Discount", total: "Total", method: "Payment",
    methods: { COD: "Cash on delivery", INSTAPAY: "InstaPay" } as Record<string, string>,
    details: "Order details and receipt:",
    pay: "Pay and upload your transfer screenshot here:",
    thanks: "Thank you for choosing us 💜",
  },
};

function block(o: OrderMessageInput, locale: "ar" | "en"): string {
  const t = TEXT[locale];
  const unpaid = o.status === "AWAITING_PAYMENT";
  const opening = unpaid ? t.unpaid : o.status === "AWAITING_PAYMENT_VERIFICATION" ? t.checking : t.confirmed;
  const money = (n: number) => formatMoney(n, locale);
  return [
    t.hello(o.name),
    opening(o.number),
    "",
    ...o.items.flatMap((i) => {
      const { size, choices } = splitItemLabel(i.label);
      return [
        `• ${(locale === "ar" && i.nameAr) || i.nameEn}${size ? ` (${size})` : ""} × ${i.qty}: ${money(i.total)}`,
        ...(choices.length && i.qty > 1 ? [`  ${eachText(locale)}`] : []),
        ...choices.map((c) => `  - ${c.n === null ? "" : `${c.n} × `}${c.name}`),
      ];
    }),
    "",
    `${t.delivery}: ${money(o.deliveryFee)}`,
    ...(o.discount > 0 ? [`${t.discount}: ${money(o.discount)}`] : []),
    `${t.total}: ${money(o.total)}`,
    `${t.method}: ${t.methods[o.paymentMethod] ?? o.paymentMethod}`,
    ...(o.link ? ["", unpaid ? t.pay : t.details, o.link(locale)] : []),
    "",
    t.thanks,
  ].join("\n");
}

/** The confirmation staff send from their own WhatsApp, one separate message per language. A cancelled order gets none. */
export function orderMessages(o: OrderMessageInput): { ar: string; en: string } | null {
  if (o.status === "CANCELLED") return null;
  return { ar: block(o, "ar"), en: block(o, "en") };
}
