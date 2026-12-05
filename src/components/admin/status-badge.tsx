import { getTranslations } from "next-intl/server";

const TONE: Record<string, string> = {
  AWAITING_PAYMENT: "bg-amber-100 text-amber-900", AWAITING_PAYMENT_VERIFICATION: "bg-orange-100 text-orange-900", CONFIRMED: "bg-blue-100 text-blue-900",
  PREPARING: "bg-indigo-100 text-indigo-900", READY_FOR_DELIVERY: "bg-violet-100 text-violet-900", OUT_FOR_DELIVERY: "bg-cyan-100 text-cyan-900",
  DELIVERED: "bg-green-100 text-green-900", CANCELLED: "bg-red-100 text-red-900",
  UNPAID: "bg-stone-100 text-stone-800", AWAITING_VERIFICATION: "bg-orange-100 text-orange-900", PAID: "bg-green-100 text-green-900",
  REJECTED: "bg-red-100 text-red-900", REFUND_REVIEW: "bg-red-100 text-red-900", REFUNDED: "bg-stone-200 text-stone-800",
};

export async function StatusBadge({ value, kind, locale }: { value: string; kind: "order" | "pay" | "method"; locale: string }) {
  const t = await getTranslations({ locale, namespace: "Status" });
  const label = kind === "order" ? t(value) : kind === "pay" ? t(`pay.${value}`) : t(`method.${value}`);
  return <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${kind === "method" ? "bg-plum/10 text-plum" : (TONE[value] ?? "bg-stone-100")}`}>{label}</span>;
}
