"use client";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { MIX_CHOCOLATES, MIX_SHAPES, type MixChocolate, type MixShape } from "@/lib/store/mix-choice";
import type { BoxChoice } from "./box-picker";

/** Step by step: shape (hearts / roses / squares; skipped when the box holds one shape) -> chocolate (milk / dark / white) -> the fillings of that kind, with + and - for each. */
export function MixPicker({ size, choices, value, onChange }: { size: number; choices: BoxChoice[]; value: string[]; onChange: (next: string[]) => void }) {
  const t = useTranslations("Store.box");
  const [pickedShape, setShape] = useState<MixShape | null>(null);
  const [chocolate, setChocolate] = useState<MixChocolate | null>(null);
  const shapes = MIX_SHAPES.filter((s) => choices.some((c) => c.mix?.shape === s));
  const shape = shapes.length === 1 ? shapes[0] : pickedShape;
  const byId = new Map(choices.map((c) => [c.id, c]));
  const count = (id: string) => value.filter((x) => x === id).length;
  const inShape = (s: MixShape, c?: MixChocolate) => value.filter((id) => { const m = byId.get(id)?.mix; return m && m.shape === s && (!c || m.chocolate === c); }).length;
  const full = value.length >= size;
  const ready = value.length === size;
  const chosenIds = [...new Set(value)];
  const step = "h-10 w-10 rounded-full text-xl transition hover:bg-plum/10 disabled:opacity-30";
  const card = "relative flex min-h-24 flex-col items-center justify-center gap-1 rounded-2xl border-2 border-plum/10 bg-white p-4 text-center text-lg font-semibold transition hover:border-plum focus-visible:border-plum";
  const badge = (n: number) => n > 0 && <span className="absolute end-2 top-2 min-w-6 rounded-full bg-plum px-2 py-0.5 text-sm text-blush tabular-nums">{n}</span>;
  const back = (label: string, to: () => void) => <button type="button" onClick={to} className="rounded-full border border-plum/30 px-4 py-2 text-sm font-semibold transition hover:bg-plum hover:text-blush">← {label}</button>;

  const fillings = shape && chocolate ? choices.filter((c) => c.mix && c.mix.shape === shape && c.mix.chocolate === chocolate).sort((a, b) => (a.order ?? 0) - (b.order ?? 0)) : [];

  return (
    <fieldset className="space-y-4">
      <legend className="text-sm font-semibold">{t("title")}</legend>
      <p role="status" className={`rounded-full px-4 py-2 text-sm font-semibold ${ready ? "bg-plum text-blush" : "bg-blush-50"}`}>{t("count", { chosen: value.length, size })}</p>

      {!shape && (
        <>
          <p className="text-sm text-plum-500">{t("mix.pickShape")}</p>
          <ul className="grid grid-cols-3 gap-3">
            {shapes.map((s) => <li key={s}><button type="button" onClick={() => setShape(s)} className={`${card} w-full`}>{badge(inShape(s))}{t(`mix.shape.${s}`)}</button></li>)}
          </ul>
        </>
      )}

      {shape && !chocolate && (
        <>
          <div className="flex flex-wrap items-center gap-3">{shapes.length > 1 && back(t("mix.allShapes"), () => setShape(null))}<h3 className="text-lg font-bold">{t(`mix.shape.${shape}`)}</h3></div>
          <p className="text-sm text-plum-500">{t("mix.pickChocolate")}</p>
          <ul className="grid grid-cols-3 gap-3">
            {MIX_CHOCOLATES.map((c) => <li key={c}><button type="button" onClick={() => setChocolate(c)} className={`${card} w-full`}>{badge(inShape(shape, c))}{t(`mix.chocolate.${c}`)}</button></li>)}
          </ul>
        </>
      )}

      {shape && chocolate && (
        <>
          <div className="flex flex-wrap items-center gap-3">{back(t(`mix.shape.${shape}`), () => setChocolate(null))}<h3 className="text-lg font-bold">{t(`mix.shape.${shape}`)} · {t(`mix.chocolate.${chocolate}`)}</h3></div>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {fillings.map((c) => {
              const n = count(c.id);
              return (
                <li key={c.id} className={`flex flex-col rounded-2xl border-2 bg-white ${n ? "border-plum" : "border-plum/10"}`}>
                  <p className="flex-1 px-3 pt-3 text-sm font-medium leading-snug">{t.has(`mix.filling.${c.mix!.filling}`) ? t(`mix.filling.${c.mix!.filling}` as "mix.filling.almond") : c.name}</p>
                  <div className="flex items-center justify-center gap-2 p-2">
                    <button type="button" className={step} disabled={!n} onClick={() => { const at = value.indexOf(c.id); onChange(value.filter((_, i) => i !== at)); }} aria-label={t("remove", { name: c.name })}>−</button>
                    <output className="w-6 text-center font-semibold tabular-nums">{n}</output>
                    <button type="button" className={step} disabled={full} onClick={() => onChange([...value, c.id])} aria-label={t("add", { name: c.name })}>+</button>
                  </div>
                </li>
              );
            })}
          </ul>
          {back(t("mix.backToChocolate"), () => setChocolate(null))}
        </>
      )}

      {chosenIds.length > 0 && (
        <div className="space-y-2 rounded-2xl bg-blush-50 p-4">
          <p className="text-sm font-semibold">{t("mix.yourBox")}</p>
          <ul className="flex flex-wrap gap-2">
            {chosenIds.map((id) => (
              <li key={id} className="flex items-center gap-1 rounded-full bg-white py-1 ps-3 pe-1 text-sm">
                <span>{byId.get(id)?.name} ×{count(id)}</span>
                <button type="button" onClick={() => { const at = value.indexOf(id); onChange(value.filter((_, i) => i !== at)); }} aria-label={t("remove", { name: byId.get(id)?.name ?? "" })} className="h-7 w-7 rounded-full text-base hover:bg-plum/10">−</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </fieldset>
  );
}
