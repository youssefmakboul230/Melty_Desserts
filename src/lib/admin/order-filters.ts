import { ORDER_STATUSES, PAYMENT_METHODS } from "@/lib/order-status";

export const PAY_STATUSES = ["UNPAID", "AWAITING_VERIFICATION", "PAID", "REJECTED", "REFUND_REVIEW", "REFUNDED"] as const;
export const SOURCES = ["WEBSITE", "WHATSAPP", "ADMIN", "SHOPIFY"] as const;
export const PAGE_SIZE = 25;

export type OrderFilters = { q: string; status: string; method: string; pay: string; source: string; from: string; to: string; page: number };

const pick = (v: unknown, allowed: readonly string[]) => (typeof v === "string" && allowed.includes(v) ? v : "");
const date = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");

/** Everything coming from the URL is whitelisted here before it touches a query. */
export function parseFilters(sp: Record<string, string | string[] | undefined>): OrderFilters {
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]);
  const page = Number.parseInt(String(one("page") ?? "1"), 10);
  return {
    q: String(one("q") ?? "").slice(0, 80).replace(/[,()%*\\]/g, " ").trim(),
    status: pick(one("status"), ORDER_STATUSES), method: pick(one("method"), PAYMENT_METHODS), pay: pick(one("pay"), PAY_STATUSES),
    source: pick(one("source"), SOURCES), from: date(one("from")), to: date(one("to")),
    page: Number.isFinite(page) && page > 0 && page < 10_000 ? page : 1,
  };
}

/** Start of a calendar day in Cairo (handles the +02/+03 daylight-saving switch) as an ISO instant. */
export function cairoDayStart(day: string, addDays = 0): string {
  const base = new Date(`${day}T00:00:00Z`);
  base.setUTCDate(base.getUTCDate() + addDays);
  const wanted = base.toISOString().slice(0, 10);
  for (const off of [3, 2]) {
    const t = new Date(base.getTime() - off * 3_600_000);
    const local = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(t);
    const g = (k: string) => local.find((p) => p.type === k)?.value;
    if (`${g("year")}-${g("month")}-${g("day")}` === wanted && g("hour") === "00") return t.toISOString();
  }
  return new Date(base.getTime() - 2 * 3_600_000).toISOString();
}

/** CSV cell: quotes, and neutralises spreadsheet formulas (=, +, -, @) so exported text can't run as a formula. */
export function csvCell(v: unknown): string {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
