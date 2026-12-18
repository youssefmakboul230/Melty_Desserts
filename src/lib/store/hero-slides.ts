/** Picks and orders the products shown in the homepage hero slider. The settings come from website_content 'home.hero_slider' (editable from the admin). */
export type HeroSliderConfig = { mode?: "featured" | "manual"; product_ids?: string[]; interval_seconds?: number };
type P = { id: string; isFeatured: boolean; isBestSeller: boolean; displayOrder: number; createdAt: string; categoryIds?: string[]; images?: unknown[] };

export const MIN_SECONDS = 3, MAX_SECONDS = 10, DEFAULT_SECONDS = 4, MAX_SLIDES = 8;

export const intervalMs = (c?: HeroSliderConfig): number => {
  const n = Number(c?.interval_seconds);
  return Math.round(Math.min(MAX_SECONDS, Math.max(MIN_SECONDS, Number.isFinite(n) && n > 0 ? n : DEFAULT_SECONDS)) * 1000);
};

export function pickSlides<T extends P>(all: T[], c?: HeroSliderConfig): T[] {
  if (c?.mode === "manual" && c.product_ids?.length) {
    const byId = new Map(all.map((p) => [p.id, p]));
    const chosen = c.product_ids.map((id) => byId.get(id)).filter((p): p is T => !!p);
    if (chosen.length) return chosen.slice(0, MAX_SLIDES);          // manual order is respected; unknown/hidden ids are skipped
  }
  const byOrder = (a: T, b: T) => a.displayOrder - b.displayOrder;
  const featured = all.filter((p) => p.isFeatured).sort(byOrder);
  if (featured.length) return featured.slice(0, MAX_SLIDES);
  const best = all.filter((p) => p.isBestSeller).sort(byOrder);
  if (best.length) return best.slice(0, MAX_SLIDES);
  // Nothing marked: a mix across the categories (newest first inside each), preferring products that have a photo — so the slider is not all one kind (e.g. only gift boxes).
  const newest = [...all].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const withPhoto = newest.filter((p) => (p.images?.length ?? 1) > 0);
  const pool = withPhoto.length ? withPhoto : newest;
  const groups = new Map<string, T[]>();
  for (const p of pool) { const k = p.categoryIds?.[0] ?? ""; const g = groups.get(k); if (g) g.push(p); else groups.set(k, [p]); }
  const lists = [...groups.values()], out: T[] = [];
  for (let round = 0; out.length < Math.min(MAX_SLIDES, pool.length); round++) for (const g of lists) if (round < g.length && out.length < MAX_SLIDES) out.push(g[round]);
  return out;
}
