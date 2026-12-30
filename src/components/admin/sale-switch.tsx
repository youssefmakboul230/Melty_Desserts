"use client";
import { useOptimistic, useState, useTransition } from "react";
import { setProductOnSaleAction, setSizeOnSaleAction } from "@/server/erp-actions";

export type SwitchLabels = { stop: string; start: string; sizes: string; errors: Record<"forbidden" | "nosize" | "lastsize" | "failed", string> };

function useSwitch(active: boolean, save: (on: boolean) => ReturnType<typeof setProductOnSaleAction>, labels: SwitchLabels) {
  const [on, setOn] = useOptimistic(active);
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const flip = () => start(async () => {
    setError(null); setOn(!on);
    const r = await save(!on).catch(() => ({ ok: false as const, error: "failed" as const }));
    if (!r.ok) setError(labels.errors[r.error]);
  });
  return { on, busy, error, flip };
}

/** Stops or starts selling a product: customers stop seeing it, nothing is deleted. */
export function ProductSwitch({ id, name, active, labels }: { id: string; name: string; active: boolean; labels: SwitchLabels }) {
  const { on, busy, error, flip } = useSwitch(active, (next) => setProductOnSaleAction({ id, on: next }), labels);
  return (
    <span className="flex flex-col items-end gap-1">
      <button type="button" onClick={flip} disabled={busy} aria-label={`${on ? labels.stop : labels.start}: ${name}`}
        className={`min-h-11 min-w-24 rounded-full border-2 px-5 py-2 text-sm font-semibold transition disabled:opacity-60 ${on ? "border-red-300 bg-white text-red-800 hover:bg-red-50" : "border-green-700 bg-green-700 text-white hover:bg-green-800"}`}>
        {on ? labels.stop : labels.start}
      </button>
      {error && <span role="alert" className="max-w-56 text-xs text-red-800">{error}</span>}
    </span>
  );
}

function SizeChip({ size, name, labels }: { size: { id: string; label: string; active: boolean }; name: string; labels: SwitchLabels }) {
  const { on, busy, error, flip } = useSwitch(size.active, (next) => setSizeOnSaleAction({ id: size.id, on: next }), labels);
  return (
    <>
      <button type="button" role="switch" aria-checked={on} aria-label={`${name}: ${size.label}`} onClick={flip} disabled={busy}
        className={`inline-flex min-h-10 items-center gap-2 rounded-full border px-4 py-1.5 text-sm font-semibold transition disabled:opacity-60 ${on ? "border-green-700/40 bg-green-50 text-green-900" : "border-plum/20 bg-white text-plum-500"}`}>
        <span aria-hidden="true" className={`flex h-4 w-7 items-center rounded-full p-0.5 ${on ? "justify-end bg-green-700" : "justify-start bg-plum/25"}`}><span className="h-3 w-3 rounded-full bg-white" /></span>
        <span className={on ? "" : "line-through"}>{size.label}</span>
      </button>
      {error && <span role="alert" className="text-xs text-red-800">{error}</span>}
    </>
  );
}

/** One switch per size, for products that have more than one. */
export function SizeSwitches({ sizes, name, labels }: { sizes: { id: string; label: string; active: boolean }[]; name: string; labels: SwitchLabels }) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-plum/10 px-3 py-2">
      <span className="text-xs font-semibold text-plum-500">{labels.sizes}</span>
      {sizes.map((s) => <SizeChip key={s.id} size={s} name={name} labels={labels} />)}
    </div>
  );
}
