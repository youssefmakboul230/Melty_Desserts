"use client";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { getConsent, metaTrack, subscribeConsent } from "@/lib/tracking/meta";

/** Fires one Pixel event when the component appears (and consent exists). Values must come from server data. */
export function TrackEvent({ name, params, once }: { name: string; params: Record<string, unknown>; once: string }) {
  const consent = useSyncExternalStore(subscribeConsent, getConsent, () => null);
  const sent = useRef<string | null>(null);
  const body = JSON.stringify(params);
  useEffect(() => {
    if (consent !== "granted" || sent.current === once) return;
    sent.current = once;
    metaTrack(name, JSON.parse(body) as Record<string, unknown>);
  }, [consent, name, body, once]);
  return null;
}
