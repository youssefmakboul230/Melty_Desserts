import { FROM_META, siteTrack } from "@/lib/tracking/analytics";

/**
 * Browser side of Meta tracking. Nothing here runs on the server, and nothing is sent before the visitor accepts.
 * The Pixel ID is public by design (it is visible on every site that uses a Pixel) but still comes from the environment.
 */
type Fbq = ((...args: unknown[]) => void) & { callMethod?: (...args: unknown[]) => void; queue: unknown[][]; loaded: boolean; version: string; push: unknown };
declare global { interface Window { fbq?: Fbq; _fbq?: Fbq; __meltyPixelReady?: boolean } }

export const PIXEL_ID = (process.env.NEXT_PUBLIC_META_PIXEL_ID ?? "").trim();
export const pixelEnabled = /^\d{8,20}$/.test(PIXEL_ID);

export const CONSENT_KEY = "melty.consent.v1";
export type Consent = "granted" | "denied";
const CONSENT_EVENT = "melty:consent";

/**
 * There is no banner: tracking is ON unless the visitor switched it off ("Cookie settings" in the footer) or their browser sends
 * Do Not Track / Global Privacy Control. A stored choice always wins.
 */
export function getConsent(): Consent | null {
  if (typeof window === "undefined") return null;
  try {
    const v = localStorage.getItem(CONSENT_KEY);
    if (v === "granted" || v === "denied") return v;
  } catch { /* storage blocked: fall through to the default */ }
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  return nav.globalPrivacyControl || navigator.doNotTrack === "1" ? "denied" : "granted";
}
export function setConsent(v: Consent | null) {
  try { if (v) localStorage.setItem(CONSENT_KEY, v); else localStorage.removeItem(CONSENT_KEY); } catch { /* storage blocked: the choice just lasts until reload */ }
  window.dispatchEvent(new Event(CONSENT_EVENT));
}
export const subscribeConsent = (cb: () => void) => {
  window.addEventListener(CONSENT_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => { window.removeEventListener(CONSENT_EVENT, cb); window.removeEventListener("storage", cb); };
};

/** Loads fbevents.js once and initialises the Pixel once, however many times this is called. */
export function loadPixel(): boolean {
  if (!pixelEnabled || typeof window === "undefined") return false;
  if (window.__meltyPixelReady) return true;
  if (!window.fbq) {
    const n = function (...args: unknown[]) { if (n.callMethod) n.callMethod(...args); else n.queue.push(args); } as Fbq;
    n.push = n; n.loaded = true; n.version = "2.0"; n.queue = [];
    window.fbq = n; window._fbq = n;
    // The stub above queues every call, so the 280 KB script itself can wait until the page is done loading (or the visitor first interacts) — it no longer competes with the photos and the page's own JS.
    let injected = false;
    const inject = () => {
      if (injected) return; injected = true;
      const s = document.createElement("script");
      s.async = true; s.src = "https://connect.facebook.net/en_US/fbevents.js";
      document.head.appendChild(s);
    };
    const later = () => {
      const run = () => { window.setTimeout(inject, 1500); };
      if (document.readyState === "complete") run(); else window.addEventListener("load", run, { once: true });
      for (const ev of ["pointerdown", "keydown", "scroll", "touchstart"]) window.addEventListener(ev, inject, { once: true, passive: true });
      window.setTimeout(inject, 6000);
    };
    later();
  }
  window.fbq!("init", PIXEL_ID);
  window.__meltyPixelReady = true;
  return true;
}

export const newEventId = (): string => crypto.randomUUID();

const STANDARD = new Set(["PageView", "ViewContent", "Search", "AddToCart", "InitiateCheckout", "AddPaymentInfo", "Purchase"]);

/**
 * Sends one event to the Pixel and returns its event_id (the server-side copy must reuse that exact id for deduplication).
 * Does nothing without consent or without a Pixel ID, so callers never need to check.
 */
export function metaTrack(name: string, params: Record<string, unknown> = {}, eventId: string = newEventId()): string {
  if (getConsent() !== "granted") return eventId;
  const mine = FROM_META[name];                    // first-party statistics see the same events, independent of the Pixel
  if (mine) {
    const ids = Array.isArray(params.content_ids) ? (params.content_ids as unknown[]) : [];
    siteTrack(mine, { product: String(params.content_name ?? params.search_string ?? "") || undefined, item: ids[0] ? String(ids[0]) : undefined });
  }
  if (!loadPixel()) return eventId;
  window.fbq!(STANDARD.has(name) ? "track" : "trackCustom", name, params, { eventID: eventId });
  return eventId;
}
