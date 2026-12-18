import { z } from "zod";

const text = (max: number) => z.string().trim().max(max);
const id = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);
const optional = (max: number) => text(max).nullish().transform((v) => (v ? v : null));

export const EVENTS = ["page_view", "product_view", "search", "add_to_cart", "remove_from_cart", "begin_checkout", "order_placed"] as const;

const batch = z.object({
  v: id, s: id,
  d: z.enum(["mobile", "tablet", "desktop"]).catch("desktop"),
  l: z.string().regex(/^[a-z]{2}$/).catch("en"),
  a: z.object({ source: optional(80), medium: optional(60), campaign: optional(100), ref: optional(100), fs: optional(80), fm: optional(60), fc: optional(100) }).default({ source: null, medium: null, campaign: null, ref: null, fs: null, fm: null, fc: null }),
  ping: z.string().max(200).optional(),
  events: z.array(z.object({
    id, e: z.enum(EVENTS), p: optional(200), product: optional(120), item: optional(64), order: optional(40),
  })).max(20),
});
export type Batch = z.infer<typeof batch>;

/** Returns the cleaned batch, or null when it is malformed. Never throws. */
export function parseBatch(raw: string): Batch | null {
  if (raw.length > 16_000) return null;
  try {
    const r = batch.safeParse(JSON.parse(raw));
    return r.success ? r.data : null;
  } catch { return null; }
}

/** Crawlers, monitors and headless browsers are not visitors. */
export const isBot = (ua: string | null): boolean => !ua || /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|monitor|uptime|curl|wget|python|node-fetch|axios|preview|facebookexternalhit|whatsapp/i.test(ua);

/** Small in-memory limiter per server instance: a cheap first line of defence that costs no database call. */
const hits = new Map<string, { n: number; reset: number }>();
export function allowIngest(key: string, max = 120, windowMs = 60_000, now = Date.now()): boolean {
  if (hits.size > 5000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
  const h = hits.get(key);
  if (!h || h.reset < now) { hits.set(key, { n: 1, reset: now + windowMs }); return true; }
  h.n += 1;
  return h.n <= max;
}
