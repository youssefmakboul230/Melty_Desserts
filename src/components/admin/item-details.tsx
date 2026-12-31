import { eachText, splitItemLabel } from "@/lib/item-label";

/** The size of an order line, then what is inside it, for whoever packs it: one kind per row, its count in front. */
export function ItemDetails({ label, qty, locale, className = "" }: { label: string | null | undefined; qty: number; locale: string; className?: string }) {
  const { size, choices } = splitItemLabel(label);
  if (!size && choices.length === 0) return null;
  const num = new Intl.NumberFormat(locale === "ar" ? "ar-EG" : "en-GB");
  return (
    <span className={`block ${className}`}>
      {size && <span className="block"><bdi>{size}</bdi></span>}
      {choices.length > 0 && qty > 1 && <span className="mt-1 block font-semibold">{eachText(locale)}</span>}
      {choices.length > 0 && (
        <span role="list" className="mt-1 block max-w-sm divide-y divide-plum/10 rounded-xl border border-plum/10 bg-plum/5 px-3">
          {choices.map((c, n) => (
            <span role="listitem" key={n} className="flex gap-2 py-1.5">
              <b className="min-w-8 shrink-0 tabular-nums">{c.n === null ? "•" : `${num.format(c.n)} ×`}</b><bdi className="min-w-0">{c.name}</bdi>
            </span>
          ))}
        </span>
      )}
    </span>
  );
}
