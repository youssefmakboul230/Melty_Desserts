"use client";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { getConsent, loadPixel, metaTrack, pixelEnabled, subscribeConsent } from "@/lib/tracking/meta";

/** Mounted in the public layout only, so admin pages are never tracked. One PageView per path, even under React strict mode. */
export function MetaPixel() {
  const consent = useSyncExternalStore(subscribeConsent, getConsent, () => null);
  const pathname = usePathname();
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (!pixelEnabled || consent !== "granted" || last.current === pathname) return;
    last.current = pathname;
    if (loadPixel()) metaTrack("PageView");
  }, [consent, pathname]);
  return null;
}
