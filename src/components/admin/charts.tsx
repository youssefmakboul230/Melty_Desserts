/** Small, dependency-free charts. Each has a text summary for screen readers; values are never the only way to read a bar. */
const PLUM = "#4B1D3F";

export function BarChart({ data, format, label, color = PLUM }: { data: { label: string; value: number }[]; format: (n: number) => string; label: string; color?: string }) {
  const W = 640; const H = 220; const padL = 8; const padB = 28; const padT = 12;
  const max = Math.max(0, ...data.map((d) => d.value));
  const top = max === 0 ? 1 : max;
  const n = Math.max(1, data.length);
  const slot = (W - padL * 2) / n;
  const bw = Math.min(28, Math.max(2, slot * 0.7));
  const marks = new Set([0, Math.floor((n - 1) / 2), n - 1]);
  const summary = `${label}: ${data.map((d) => `${d.label} ${format(d.value)}`).join(", ")}`;
  return (
    <figure className="space-y-2">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={summary} className="h-auto w-full" style={{ direction: "ltr" }}>
        <line x1={padL} x2={W - padL} y1={H - padB} y2={H - padB} stroke={PLUM} strokeOpacity="0.2" />
        <text x={padL} y={padT} fontSize="11" fill={PLUM} fillOpacity="0.7">{format(max)}</text>
        {data.map((d, i) => {
          const h = Math.max(d.value > 0 ? 2 : 0, ((H - padB - padT - 12) * d.value) / top);
          const x = padL + i * slot + (slot - bw) / 2;
          return (
            <g key={d.label}>
              <rect x={x} y={H - padB - h} width={bw} height={h} rx="3" fill={color}><title>{`${d.label}: ${format(d.value)}`}</title></rect>
              {marks.has(i) && <text x={x + bw / 2} y={H - 8} fontSize="11" textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"} fill={PLUM} fillOpacity="0.7">{d.label}</text>}
            </g>
          );
        })}
      </svg>
      <figcaption className="text-sm font-semibold">{label}</figcaption>
    </figure>
  );
}

/** Horizontal bars for rankings (best sellers, categories of expenses...). */
export function HBars({ rows, format }: { rows: { label: string; value: number; sub?: string }[]; format: (n: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.value)));
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.label} className="space-y-1">
          <div className="flex items-baseline justify-between gap-3 text-sm"><span className="min-w-0 truncate font-medium">{r.label}</span><span className="shrink-0 font-semibold tabular-nums">{format(r.value)}</span></div>
          <div className="h-2.5 overflow-hidden rounded-full bg-plum/10" aria-hidden="true"><div className={`h-full rounded-full ${r.value < 0 ? "bg-red-600" : "bg-plum"}`} style={{ width: `${Math.max(2, (Math.abs(r.value) / max) * 100)}%` }} /></div>
          {r.sub && <p className="text-xs text-plum-500">{r.sub}</p>}
        </li>
      ))}
    </ul>
  );
}

export function Kpi({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "good" | "bad" }) {
  return (
    <div className="rounded-2xl bg-white p-5 shadow-sm shadow-plum/5">
      <p className={`text-3xl font-bold tabular-nums ${tone === "bad" ? "text-red-700" : tone === "good" ? "text-green-800" : ""}`}>{value}</p>
      <p className="mt-1 text-sm font-semibold">{label}</p>
      {hint && <p className="text-xs text-plum-500">{hint}</p>}
    </div>
  );
}
