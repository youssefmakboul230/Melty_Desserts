"use client";

export function PrintButton({ label }: { label: string }) {
  return <button type="button" onClick={() => window.print()} className="rounded-full bg-plum px-6 py-3 text-sm font-semibold text-blush print:hidden">{label}</button>;
}
