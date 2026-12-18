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

export function getConsent(): Consent | null {
  try {
    const v = localStorage.getItem(CONSENT_KEY);
    return v === "granted" || v === "denied" ? v : null;
  } catch { return null; }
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
    const s = document.createElement("script");
    s.async = true; s.src = "https://connect.facebook.net/en_US/fbevents.js";
    document.head.appendChild(s);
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
  if (getConsent() !== "granted" || !loadPixel()) return eventId;
  window.fbq!(STANDARD.has(name) ? "track" : "trackCustom", name, params, { eventID: eventId });
  return eventId;
}
