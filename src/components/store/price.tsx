import { formatMoney } from "@/lib/store/money";

export function Price({ unit, list, locale, from = false, fromLabel, size = "md", off }: { off?: string; unit: number; list?: number; locale: string; from?: boolean; fromLabel?: string; size?: "md" | "lg" }) {
  const sale = list != null && list > unit;
  return (
    <p className={`flex flex-wrap items-baseline gap-x-2 ${size === "lg" ? "text-2xl" : "text-base"}`}>
      {from && fromLabel && <span className="text-sm font-normal text-plum-300">{fromLabel}</span>}
      <span className="font-bold tabular-nums">{formatMoney(unit, locale)}</span>
      {sale && <s className="text-sm font-normal tabular-nums text-plum-300" aria-label={formatMoney(list, locale)}>{formatMoney(list, locale)}</s>}
      {sale && off && <span className="rounded-full bg-gold px-2 py-0.5 text-xs font-semibold text-white">{off}</span>}
    </p>
  );
}
