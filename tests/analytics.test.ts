import { describe, expect, it } from "vitest";
import { DEFAULT_SEGMENTS, overview, segmentRulesFrom, sortStats, toStat, type RawStat } from "@/lib/analytics";

const now = Date.parse("2026-12-07T12:00:00Z");
const ago = (d: number) => new Date(now - d * 86_400_000).toISOString();
const raw = (o: Partial<RawStat>): RawStat => ({ id: "a", name: "A", phone: "1", orders: 1, spent: 100, lifetime_value: 80, first_order: ago(5), last_order: ago(5), recent_orders: 1, ...o });

describe("customer segments and frequency", () => {
  it("a first-time buyer is new, with no made-up frequency", () => {
    const c = toStat(raw({}), DEFAULT_SEGMENTS, now);
    expect(c.segments).toEqual(["new"]);
    expect([c.perMonth, c.perWeek, c.daysBetween]).toEqual([null, null, null]);
  });
  it("recognises VIP, frequent, high spending, returning", () => {
    const c = toStat(raw({ orders: 6, spent: 4000, recent_orders: 4, first_order: ago(120), last_order: ago(2) }), DEFAULT_SEGMENTS, now);
    expect(c.segments).toEqual(["vip", "frequent", "high_spend", "returning"]);
    expect(Math.round(c.daysBetween!)).toBe(24);
    expect(c.perMonth).toBeCloseTo(1.52, 1);
  });
  it("splits at-risk from inactive by days since the last order", () => {
    expect(toStat(raw({ orders: 2, first_order: ago(200), last_order: ago(60) }), DEFAULT_SEGMENTS, now).segments).toContain("at_risk");
    const gone = toStat(raw({ orders: 2, first_order: ago(300), last_order: ago(120) }), DEFAULT_SEGMENTS, now).segments;
    expect(gone).toContain("inactive");
    expect(gone).not.toContain("at_risk");
  });
  it("falls back to the defaults when saved rules are broken", () => {
    expect(segmentRulesFrom({ at_risk_days: 200, inactive_days: 100 })).toEqual(DEFAULT_SEGMENTS);
    expect(segmentRulesFrom({ high_spend: 500 }).high_spend).toBe(500);
  });
  it("sorts both ways and reports nothing when there is no data", () => {
    const rows = [toStat(raw({ id: "1", spent: 10 }), DEFAULT_SEGMENTS, now), toStat(raw({ id: "2", name: "B", spent: 90 }), DEFAULT_SEGMENTS, now)];
    expect(sortStats(rows, "spent", "desc").map((c) => c.id)).toEqual(["2", "1"]);
    expect(sortStats(rows, "spent", "asc").map((c) => c.id)).toEqual(["1", "2"]);
    expect(overview([])).toMatchObject({ customers: 0, repeatRate: null, averageValue: null, averageGap: null });
  });
});
