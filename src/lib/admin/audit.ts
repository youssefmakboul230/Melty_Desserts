/** Which fields changed between two audit snapshots, as short readable text. */
export function auditChanges(oldData: Record<string, unknown> | null, newData: Record<string, unknown> | null): { field: string; from: string; to: string }[] {
  const show = (v: unknown) => {
    if (v === null || v === undefined || v === "") return "—";
    const s = typeof v === "object" ? JSON.stringify(v) : String(v);
    return s.length > 120 ? `${s.slice(0, 117)}…` : s;
  };
  const skip = new Set(["updated_at", "created_at", "updated_by"]);
  const keys = new Set([...Object.keys(oldData ?? {}), ...Object.keys(newData ?? {})]);
  return [...keys]
    .filter((k) => !skip.has(k) && JSON.stringify(oldData?.[k] ?? null) !== JSON.stringify(newData?.[k] ?? null))
    .map((k) => ({ field: k, from: show(oldData?.[k]), to: show(newData?.[k]) }));
}
