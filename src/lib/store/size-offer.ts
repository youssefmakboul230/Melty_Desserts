/** The size the owner wants to sell most, by SKU. Its product opens with this size selected while that size is on sale. */
const PUSHED_SKUS: ReadonlySet<string> = new Set(["MD-COOKIE-POPS-L"]);

type V = { sku: string; priced: boolean; stock?: { inStock: boolean } };
/** The size selected when the page opens: the pushed one if it can be bought, else the first in stock, else the first. */
export const initialVariant = <T extends V>(variants: T[]): T =>
  variants.find((v) => PUSHED_SKUS.has(v.sku) && v.priced && v.stock?.inStock) ?? variants.find((v) => v.stock?.inStock) ?? variants[0];

/** Every cookie pops size shows what the offer saves, also while the pushed size is stopped. */
export const showsSavings = (variants: { sku: string }[]) => variants.some((v) => v.sku.startsWith("MD-COOKIE-POPS-"));
/** What the customer really saves on one piece today (0 when no offer is running). */
export const savingOf = (v: { price: number; unit: number; onSale: boolean }) => (v.onSale ? Math.max(0, Math.round((v.price - v.unit) * 100) / 100) : 0);
