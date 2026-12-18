"use client";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { getConsent, metaTrack, subscribeConsent } from "@/lib/tracking/meta";

/**
 * Fires one Pixel event when the component appears (and consent exists). Values must come from server data.
 * `eventId` makes it the browser copy of a server-side event; `remember` stores that it was sent on this device,
 * so refreshing or revisiting the page never sends it again.
 */
export function TrackEvent({ name, params, once, eventId, remember }: { name: string; params: Record<string, unknown>; once: string; eventId?: string; remember?: boolean }) {
  const consent = useSyncExternalStore(subscribeConsent, getConsent, () => null);
  const sent = useRef<string | null>(null);
  const body = JSON.stringify(params);
  useEffect(() => {
    if (consent !== "granted" || sent.current === once) return;
    const key = `melty.sent.${name}.${once}`;
    try { if (remember && localStorage.getItem(key)) return; } catch { /* storage blocked: the shared event_id still protects against duplicates */ }
    sent.current = once;
    metaTrack(name, JSON.parse(body) as Record<string, unknown>, eventId);
    try { if (remember) localStorage.setItem(key, "1"); } catch { /* ignore */ }
  }, [consent, name, body, once, eventId, remember]);
  return null;
}
