const KEY = "melty_orders";
type Ref = { number: string; token: string };

export function readOrderRefs(): Ref[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]") as Ref[];
    return Array.isArray(v) ? v.filter((r) => typeof r?.number === "string" && typeof r?.token === "string").slice(0, 3) : [];
  } catch {
    return [];
  }
}

export function rememberOrder(ref: Ref): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([ref, ...readOrderRefs().filter((r) => r.number !== ref.number)].slice(0, 3)));
  } catch {
    /* private mode: nothing to remember */
  }
}
