"use client";

import { useEffect } from "react";

/** auto: opened from the order's "Print receipt" button (?print=1), so the print dialog opens by itself. */
export function PrintButton({ label, auto = false }: { label: string; auto?: boolean }) {
  useEffect(() => {
    if (!auto) return;
    let cancelled = false;
    // Wait for the fonts, otherwise the first print can come out with missing or fallback letters.
    void document.fonts.ready.then(() => {
      if (cancelled) return;
      // Drop ?print=1 first, so a refresh doesn't print again.
      window.history.replaceState(window.history.state, "", window.location.pathname);
      window.print();
    });
    return () => { cancelled = true; };
  }, [auto]);
  return <button type="button" onClick={() => window.print()} className="rounded-full bg-plum px-6 py-3 text-sm font-semibold text-blush print:hidden">{label}</button>;
}
