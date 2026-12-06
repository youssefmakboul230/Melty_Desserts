/** Message texts use {placeholders}. Meta-approved templates use {{1}}, {{2}}... in the SAME order as the placeholders appear in the text. */
export type Vars = Record<string, string | number | null | undefined>;
const PLACEHOLDER = /\{([a-z_]+)\}/g;

export function render(body: string, vars: Vars): string {
  return body.replace(PLACEHOLDER, (_m, k: string) => String(vars[k] ?? ""));
}
/** Ordered, de-duplicated placeholder names: these become the template's body parameters. */
export function placeholderOrder(body: string): string[] {
  const seen: string[] = [];
  for (const m of body.matchAll(PLACEHOLDER)) if (!seen.includes(m[1])) seen.push(m[1]);
  return seen;
}
export function templateParams(body: string, vars: Vars): string[] {
  // Meta rejects empty parameters, so a missing value becomes a dash.
  return placeholderOrder(body).map((k) => String(vars[k] ?? "").replace(/\s+/g, " ").trim().slice(0, 1000) || "-");
}
export const ORDER_STATUS_TEXT: Record<string, { en: string; ar: string }> = {
  AWAITING_PAYMENT: { en: "waiting for your InstaPay transfer", ar: "في انتظار تحويل إنستاباي" },
  AWAITING_PAYMENT_VERIFICATION: { en: "we are checking your payment", ar: "بنراجع الدفع" },
  CONFIRMED: { en: "confirmed", ar: "تم التأكيد" },
  PREPARING: { en: "being prepared", ar: "بنجهّزه" },
  READY_FOR_DELIVERY: { en: "ready for delivery", ar: "جاهز للتوصيل" },
  OUT_FOR_DELIVERY: { en: "out for delivery", ar: "خرج للتوصيل" },
  DELIVERED: { en: "delivered", ar: "تم التسليم" },
  CANCELLED: { en: "cancelled", ar: "ملغي" },
};
