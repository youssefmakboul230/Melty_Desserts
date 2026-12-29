"use client";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { formatMoney } from "@/lib/store/money";
import { groupAreas } from "@/lib/checkout/areas";
import type { ZoneView } from "@/server/delivery";

type Props = { zones: ZoneView[]; value: string; onChange: (id: string) => void; invalid?: boolean; fieldClass: string; labelClass: string; children?: React.ReactNode };

/** Two steps: governorate (no price), then an area inside it with its delivery fee. One list only while no area has a governorate. */
export function AreaPicker({ zones, value, onChange, invalid, fieldClass, labelClass, children }: Props) {
  const t = useTranslations("Store.checkout");
  const locale = useLocale() as "en" | "ar";
  const [picked, setPicked] = useState("");
  const groups = useMemo(() => groupAreas(zones, locale), [zones, locale]);
  const split = groups.some((g) => g.key !== "OTHER");
  const areas = split ? groups.find((g) => g.key === picked)?.zones ?? [] : zones;
  const locked = split && !picked;
  return (
    <div className={split ? "grid gap-4 sm:grid-cols-2" : ""}>
      {split && (
        <label className={labelClass}>{t("governorate")}
          <select value={picked} onChange={(e) => { setPicked(e.target.value); onChange(""); }} required aria-invalid={!!invalid && !picked} className={fieldClass}>
            <option value="">{t("governoratePlaceholder")}</option>
            {groups.map((g) => <option key={g.key} value={g.key}>{t(`governorates.${g.key}`)}</option>)}
          </select>
        </label>
      )}
      <label className={labelClass}>{t("zone")}
        <select value={value} onChange={(e) => onChange(e.target.value)} required disabled={locked} aria-invalid={!!invalid && !locked && !value} className={`${fieldClass} disabled:opacity-60`}>
          <option value="">{locked ? t("governorateFirst") : t("zonePlaceholder")}</option>
          {areas.map((z) => <option key={z.id} value={z.id}>{z.name} · {formatMoney(z.fee, locale)}</option>)}
        </select>
        {children}
      </label>
    </div>
  );
}
