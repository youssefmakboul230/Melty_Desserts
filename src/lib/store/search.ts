/** Product listing helpers (pure functions: filtering, sorting, pagination, Arabic-aware text matching). */

export type SortKey = "featured" | "newest" | "price_asc" | "price_desc";
export const SORT_KEYS: readonly SortKey[] = ["featured", "newest", "price_asc", "price_desc"];
export const parseSort = (v: string | undefined): SortKey => (SORT_KEYS as readonly string[]).includes(v ?? "") ? (v as SortKey) : "featured";

/** Lowercase, strip Arabic diacritics/tatweel, and unify alef/yaa/taa-marbuta forms so "اكل" matches "أكل". */
export function normalizeText(input: string): string {
  return input
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/\s+/g, " ")
    .trim();
}

export type Listable = {
  name: string;
  displayOrder: number;
  createdAt: string;
  fromPrice: number;
  onSale: boolean;
  categoryIds: string[];
  searchText: string;
};

export type ListQuery = { q?: string; categoryId?: string; sort?: SortKey; onSale?: boolean };

export function filterAndSort<T extends Listable>(items: T[], query: ListQuery): T[] {
  const q = query.q ? normalizeText(query.q) : "";
  let out = items.filter((p) => {
    if (query.categoryId && !p.categoryIds.includes(query.categoryId)) return false;
    if (query.onSale && !p.onSale) return false;
    if (q && !normalizeText(p.searchText).includes(q)) return false;
    return true;
  });
  const by: Record<SortKey, (a: T, b: T) => number> = {
    featured: (a, b) => a.displayOrder - b.displayOrder || a.name.localeCompare(b.name),
    newest: (a, b) => b.createdAt.localeCompare(a.createdAt),
    price_asc: (a, b) => (a.fromPrice || Infinity) - (b.fromPrice || Infinity) || a.displayOrder - b.displayOrder,
    price_desc: (a, b) => b.fromPrice - a.fromPrice || a.displayOrder - b.displayOrder,
  };
  out = [...out].sort(by[query.sort ?? "featured"]);
  return out;
}

/**
 * "A little of everything" for the first screen of the shop: products are grouped by category and shape (bars, mini bars, hearts, roses,
 * squares, cookie pops, candy, dried fruit...) and then dealt out one from each group in turn. Each group keeps its own featured order,
 * so the result is stable (no random reshuffle on refresh) and the same on every device.
 */
export function mixVariety<T extends Listable & { shapeId?: string | null }>(items: T[]): T[] {
  const groups = new Map<string, T[]>();
  for (const p of [...items].sort((a, b) => a.displayOrder - b.displayOrder || a.name.localeCompare(b.name))) {
    const key = `${p.categoryIds[0] ?? ""}|${p.shapeId ?? ""}`;
    const g = groups.get(key);
    if (g) g.push(p); else groups.set(key, [p]);
  }
  const lists = [...groups.values()];
  const out: T[] = [];
  for (let round = 0; out.length < items.length; round++) {
    for (const g of lists) if (round < g.length) out.push(g[round]);
  }
  return out;
}

export function paginate<T>(items: T[], page: number, pageSize: number) {
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const current = Math.min(Math.max(Math.trunc(page) || 1, 1), pages);
  return { items: items.slice((current - 1) * pageSize, current * pageSize), page: current, pages, total: items.length };
}
