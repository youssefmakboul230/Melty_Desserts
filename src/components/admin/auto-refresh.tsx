"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Re-reads the server data every `seconds` while the tab is visible (used for the live view). */
export function AutoRefresh({ seconds = 30 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === "visible") router.refresh(); };
    const id = setInterval(refresh, seconds * 1000);
    document.addEventListener("visibilitychange", refresh);   // back to this tab: don't wait for the next tick
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", refresh); };
  }, [router, seconds]);
  return null;
}
