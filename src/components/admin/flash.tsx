/** Result banner after a form action (message keys come from the URL, so only known keys are looked up). */
export function Flash({ ok, err, okText, errText }: { ok?: string; err?: string; okText: string | null; errText: string | null }) {
  if (ok && okText) return <p role="status" className="rounded-xl bg-green-50 px-4 py-3 text-sm text-green-900">{okText}</p>;
  if (err && errText) return <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-900">{errText}</p>;
  return null;
}
