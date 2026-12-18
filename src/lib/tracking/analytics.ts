/**
 * First-party analytics, browser side. Nothing is recorded before the visitor accepts the banner, and never when the browser says
 * Do Not Track / Global Privacy Control. The visitor id is random and lives only in this browser. Events are batched and sent to /api/a.
 */
import { cleanPath, classifyTouch, deviceOf, type Touch } from "@/lib/tracking/attribution";
import { getConsent } from "@/lib/tracking/meta";

export type SiteEventName = "page_view" | "product_view" | "search" | "add_to_cart" | "remove_from_cart" | "begin_checkout" | "order_placed";
type Item = { id: string; e: SiteEventName; p?: string; product?: string; item?: string; order?: string };

const VID = "melty.vid";
const SESS = "melty.sess";
const FIRST = "melty.first";
const IDLE_MS = 30 * 60 * 1000;
const rid = () => crypto.randomUUID().replace(/-/g, "");

let queue: Item[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

export function analyticsAllowed(): boolean {
  if (typeof window === "undefined") return false;
  if (getConsent() !== "granted") return false;
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  if (nav.globalPrivacyControl || navigator.doNotTrack === "1") return false;
  return true;
}

const read = <T,>(k: string): T | null => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : null; } catch { return null; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked: tracking just stays per-page */ } };

function visitorId(): string {
  const v = read<string>(VID);
  if (typeof v === "string" && v.length >= 8) return v;
  const id = rid(); write(VID, id); return id;
}

type Sess = { id: string; last: number; touch: Touch };
function session(): Sess {
  const now = Date.now();
  const s = read<Sess>(SESS);
  if (s && now - s.last < IDLE_MS && s.id) { s.last = now; write(SESS, s); return s; }
  const touch = classifyTouch(location.search, document.referrer, location.hostname);
  const fresh: Sess = { id: rid(), last: now, touch };
  write(SESS, fresh);
  return fresh;
}

function firstTouch(current: Touch): { source: string; medium: string; campaign: string | null } {
  const f = read<{ source: string; medium: string; campaign: string | null }>(FIRST);
  if (f?.source) return f;
  const v = { source: current.source, medium: current.medium, campaign: current.campaign };
  write(FIRST, v);
  return v;
}

function envelope() {
  const s = session();
  const f = firstTouch(s.touch);
  return {
    v: visitorId(), s: s.id, d: deviceOf(window.innerWidth), l: document.documentElement.lang?.slice(0, 2) || "en",
    a: { source: s.touch.source, medium: s.touch.medium, campaign: s.touch.campaign, ref: s.touch.referrerHost, fs: f.source, fm: f.medium, fc: f.campaign },
  };
}

function send(body: unknown) {
  const json = JSON.stringify(body);
  try {
    if (navigator.sendBeacon?.("/api/a", new Blob([json], { type: "text/plain" }))) return;
  } catch { /* fall through to fetch */ }
  void fetch("/api/a", { method: "POST", body: json, keepalive: true, headers: { "content-type": "text/plain" } }).catch(() => undefined);
}

export function flushSiteEvents() {
  if (timer) { clearTimeout(timer); timer = null; }
  if (!queue.length || !analyticsAllowed()) { queue = []; return; }
  const items = queue.splice(0, 20);
  send({ ...envelope(), events: items });
  if (queue.length) flushSiteEvents();
}

const GA4: Record<SiteEventName, string> = { page_view: "page_view", product_view: "view_item", search: "search", add_to_cart: "add_to_cart", remove_from_cart: "remove_from_cart", begin_checkout: "begin_checkout", order_placed: "generate_lead" };
export const GA4_ID = (process.env.NEXT_PUBLIC_GA4_ID ?? "").trim();
const ga4Enabled = /^G-[A-Z0-9]{6,14}$/.test(GA4_ID);

/** Google Analytics 4 is OFF unless NEXT_PUBLIC_GA4_ID is set, and then still waits for the same consent. page_view is sent by the config call. */
let ga4Ready = false;
function ga4(e: SiteEventName, extra: { product?: string; item?: string }) {
  if (!ga4Enabled) return;
  const w = window as unknown as { dataLayer?: unknown[]; gtag?: (...a: unknown[]) => void };
  if (!ga4Ready) {
    ga4Ready = true;
    w.dataLayer = w.dataLayer ?? [];
    // gtag.js needs the real `arguments` object in the data layer, not an array.
    // eslint-disable-next-line prefer-rest-params
    w.gtag = function () { (w.dataLayer as unknown[]).push(arguments); };
    w.gtag("js", new Date());
    w.gtag("config", GA4_ID, { send_page_view: false, anonymize_ip: true });
    const s = document.createElement("script");
    s.async = true; s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA4_ID)}`;
    document.head.appendChild(s);
  }
  w.gtag!("event", GA4[e], e === "page_view" ? { page_path: cleanPath(location.pathname) } : { item_name: extra.product, item_id: extra.item });
}

export function siteTrack(e: SiteEventName, extra: { product?: string; item?: string; order?: string } = {}) {
  if (!analyticsAllowed()) return;
  ga4(e, extra);
  queue.push({ id: rid(), e, p: cleanPath(location.pathname), product: extra.product?.slice(0, 120), item: extra.item?.slice(0, 64), order: extra.order?.slice(0, 40) });
  if (queue.length >= 10) flushSiteEvents();
  else if (!timer) timer = setTimeout(flushSiteEvents, 2000);
}

/** "I am still here": keeps the visitor counted as online. Not stored as an event. */
export function siteHeartbeat() {
  if (!analyticsAllowed() || document.visibilityState !== "visible") return;
  send({ ...envelope(), events: [], ping: cleanPath(location.pathname) });
}

/** Meta event name -> first-party event. Lets the existing tracking calls feed both without touching every component. */
export const FROM_META: Record<string, SiteEventName | undefined> = {
  ViewContent: "product_view", Search: "search", AddToCart: "add_to_cart", RemoveFromCart: "remove_from_cart", InitiateCheckout: "begin_checkout",
};
