"use client";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { analyticsAllowed, flushSiteEvents, siteHeartbeat, siteTrack } from "@/lib/tracking/analytics";
import { getConsent, subscribeConsent } from "@/lib/tracking/meta";

/** Mounted in the public layout only (admin pages are never tracked). One page view per path, then a heartbeat once a minute while the tab is visible. */
export function SiteAnalytics() {
  const consent = useSyncExternalStore(subscribeConsent, getConsent, () => null);
  const pathname = usePathname();
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (consent !== "granted" || !analyticsAllowed() || last.current === pathname) return;
    last.current = pathname;
    siteTrack("page_view");
  }, [consent, pathname]);
  useEffect(() => {
    if (consent !== "granted") return;
    siteHeartbeat();
    const beat = setInterval(siteHeartbeat, 60_000);
    const hide = () => { if (document.visibilityState === "hidden") flushSiteEvents(); };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", flushSiteEvents);
    return () => { clearInterval(beat); document.removeEventListener("visibilitychange", hide); window.removeEventListener("pagehide", flushSiteEvents); };
  }, [consent]);
  return null;
}
