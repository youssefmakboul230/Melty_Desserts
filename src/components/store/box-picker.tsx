"use client";
import { useTranslations } from "next-intl";
import { ProductImage } from "./product-image";

export type BoxChoice = { id: string; name: string; image?: string | null };

/** Fill a mix box: `value` holds one product id per piece, so choosing two of a kind lists it twice. */
export function BoxPicker({ size, choices, value, onChange }: { size: number; choices: BoxChoice[]; value: string[]; onChange: (next: string[]) => void }) {
  const t = useTranslations("Store.box");
  const full = value.length >= size;
  const removeOne = (id: string) => { const at = value.indexOf(id); onChange(value.filter((_, i) => i !== at)); };
  const step = "h-9 w-9 rounded-full text-lg transition hover:bg-plum/10 disabled:opacity-30";
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-semibold">{t("title")}</legend>
      <p role="status" className={`rounded-full px-4 py-2 text-sm font-semibold ${full ? "bg-plum text-blush" : "bg-blush-50"}`}>{t("count", { chosen: value.length, size })}</p>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {choices.map((c) => {
          const n = value.filter((id) => id === c.id).length;
          return (
            <li key={c.id} className={`flex flex-col overflow-hidden rounded-2xl border-2 bg-white ${n ? "border-plum" : "border-plum/10"}`}>
              {c.image !== undefined && <ProductImage url={c.image ?? undefined} alt="" placeholderLabel={c.name} className="aspect-square w-full" />}
              <p className="flex-1 px-3 pt-2 text-sm font-medium leading-snug">{c.name}</p>
              <div className="flex items-center justify-center gap-2 p-2">
                <button type="button" className={step} disabled={!n} onClick={() => removeOne(c.id)} aria-label={t("remove", { name: c.name })}>−</button>
                <output className="w-6 text-center font-semibold tabular-nums">{n}</output>
                <button type="button" className={step} disabled={full} onClick={() => onChange([...value, c.id])} aria-label={t("add", { name: c.name })}>+</button>
              </div>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}
