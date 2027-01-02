import { formatMoney } from "@/lib/store/money";

export type PushMessage = { title: string; body: string; url: string; tag: string };
export type OrderPushInput = { id: string; number: string; name: string; zone: string | null; total: number; paymentMethod: string; items: { name: string; qty: number }[] };

const METHODS: Record<string, string> = { COD: "الدفع عند الاستلام", INSTAPAY: "إنستاباي" };
const clean = (s: string, max: number) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t; };

/** What the phone shows. Short: push messages are limited to about 4 KB and phones cut long text anyway. */
export function orderPushMessage(o: OrderPushInput): PushMessage {
  const items = o.items.slice(0, 4).map((i) => `${i.qty}× ${clean(i.name, 40)}`).join("، ") + (o.items.length > 4 ? ` +${o.items.length - 4}` : "");
  return {
    title: `أوردر جديد: ${formatMoney(o.total, "ar")}`,
    body: [[clean(o.name, 40), o.zone && clean(o.zone, 40)].filter(Boolean).join("، "), items, `${o.number} · ${METHODS[o.paymentMethod] ?? o.paymentMethod}`].filter(Boolean).join("\n"),
    url: `/ar/admin/orders/${o.id}`, tag: `order-${o.id}`,
  };
}
