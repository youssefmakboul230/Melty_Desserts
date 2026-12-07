import { z } from "zod";

export const segmentSchema = z.object({
  new_days: z.number().int().min(1).max(365),
  frequent_orders: z.number().int().min(2).max(1000),
  frequent_days: z.number().int().min(7).max(730),
  high_spend: z.number().min(1).max(10_000_000),
  vip_orders: z.number().int().min(2).max(1000),
  vip_spend: z.number().min(1).max(10_000_000),
  at_risk_days: z.number().int().min(7).max(730),
  inactive_days: z.number().int().min(14).max(1460),
}).refine((r) => r.at_risk_days < r.inactive_days);
export type SegmentRules = z.infer<typeof segmentSchema>;
export const DEFAULT_SEGMENTS: SegmentRules = { new_days: 30, frequent_orders: 3, frequent_days: 90, high_spend: 2000, vip_orders: 5, vip_spend: 3000, at_risk_days: 45, inactive_days: 90 };
export const segmentRulesFrom = (v: unknown): SegmentRules => {
  const p = segmentSchema.safeParse({ ...DEFAULT_SEGMENTS, ...(v && typeof v === "object" ? v : {}) });
  return p.success ? p.data : DEFAULT_SEGMENTS;
};

export const SEGMENTS = ["vip", "frequent", "high_spend", "new", "returning", "at_risk", "inactive"] as const;
export type Segment = (typeof SEGMENTS)[number];

export type RawStat = { id: string; name: string; phone: string; orders: number; spent: number; lifetime_value: number; first_order: string; last_order: string; recent_orders: number };
export type CustomerStat = {
  id: string; name: string; phone: string; orders: number; spent: number; average: number; lifetimeValue: number; first: string; last: string;
  daysSinceLast: number; daysBetween: number | null; perMonth: number | null; perWeek: number | null; segments: Segment[];
};

const DAY = 86_400_000;
/** A rate over less than a month of history would be noise, so it is left empty. */
const MIN_HISTORY_DAYS = 30;

export function toStat(r: RawStat, rules: SegmentRules, now: number): CustomerStat {
  const orders = Number(r.orders);
  const spent = Number(r.spent);
  const first = Date.parse(r.first_order);
  const last = Date.parse(r.last_order);
  const sinceFirst = Math.max(0, (now - first) / DAY);
  const sinceLast = Math.max(0, Math.floor((now - last) / DAY));
  const rate = (perDays: number) => (sinceFirst >= MIN_HISTORY_DAYS ? orders / (sinceFirst / perDays) : null);
  const segments: Segment[] = [];
  if (orders >= rules.vip_orders && spent >= rules.vip_spend) segments.push("vip");
  if (Number(r.recent_orders) >= rules.frequent_orders) segments.push("frequent");
  if (spent >= rules.high_spend) segments.push("high_spend");
  if (sinceFirst <= rules.new_days) segments.push("new");
  if (orders >= 2) segments.push("returning");
  if (orders >= 2 && sinceLast >= rules.at_risk_days && sinceLast < rules.inactive_days) segments.push("at_risk");
  if (sinceLast >= rules.inactive_days) segments.push("inactive");
  return {
    id: r.id, name: r.name, phone: r.phone, orders, spent, average: orders ? spent / orders : 0, lifetimeValue: Number(r.lifetime_value),
    first: r.first_order, last: r.last_order, daysSinceLast: sinceLast, daysBetween: orders > 1 ? (last - first) / DAY / (orders - 1) : null,
    perMonth: rate(30.44), perWeek: rate(7), segments,
  };
}

export const SORTS = ["spent", "orders", "average", "frequency", "recent", "value"] as const;
export type SortKey = (typeof SORTS)[number];

export function sortStats(rows: CustomerStat[], key: SortKey, dir: "asc" | "desc"): CustomerStat[] {
  const value: Record<SortKey, (c: CustomerStat) => number> = {
    spent: (c) => c.spent, orders: (c) => c.orders, average: (c) => c.average, frequency: (c) => c.perMonth ?? -1,
    recent: (c) => Date.parse(c.last), value: (c) => c.lifetimeValue,
  };
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => sign * (value[key](a) - value[key](b)) || a.name.localeCompare(b.name));
}

export function overview(rows: CustomerStat[]) {
  const n = rows.length;
  const returning = rows.filter((c) => c.orders >= 2).length;
  const gaps = rows.flatMap((c) => (c.daysBetween === null ? [] : [c.daysBetween]));
  return {
    customers: n, returning, repeatRate: n ? returning / n : null,
    averageValue: n ? rows.reduce((s, c) => s + c.lifetimeValue, 0) / n : null,
    averageGap: gaps.length ? gaps.reduce((s, g) => s + g, 0) / gaps.length : null,
    segments: Object.fromEntries(SEGMENTS.map((s) => [s, rows.filter((c) => c.segments.includes(s)).length])) as Record<Segment, number>,
  };
}
