"use client";
import { useEffect } from "react";
import { recoverFromStaleAssets } from "@/lib/chunk-recovery";

/** Last resort when even the page frame fails. No translations or styles can be assumed here. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => { recoverFromStaleAssets(error); }, [error]);
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", background: "#FFF9F5", color: "#4B1D3F", textAlign: "center", padding: "15vh 1rem" }}>
        <h1>Something went wrong</h1>
        <p dir="rtl" lang="ar">حصلت مشكلة. جرّب تاني بعد شوية.</p>
        <button type="button" onClick={() => retry()} style={{ background: "#4B1D3F", color: "#F7D9E3", border: 0, borderRadius: 999, padding: "0.8rem 2rem", cursor: "pointer" }}>Try again / حاول تاني</button>
      </body>
    </html>
  );
}
