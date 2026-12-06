import { describe, expect, it } from "vitest";
import { cairoToday, parseRange } from "@/lib/admin/range";

const now = new Date("2026-12-06T22:30:00Z");   // 00:30 on the 7th in Cairo (UTC+2)
describe("report date ranges (Cairo days)", () => {
  it("uses the Cairo calendar day, not UTC", () => { expect(cairoToday(now)).toBe("2026-12-07"); });
  it("presets", () => {
    expect(parseRange({ range: "today" }, now)).toMatchObject({ from: "2026-12-07", to: "2026-12-07" });
    expect(parseRange({ range: "7d" }, now)).toMatchObject({ from: "2026-12-01", to: "2026-12-07" });
    expect(parseRange({}, now)).toMatchObject({ key: "30d", from: "2026-11-08", to: "2026-12-07" });
    expect(parseRange({ range: "month" }, now)).toMatchObject({ from: "2026-12-01", to: "2026-12-07" });
    expect(parseRange({ range: "lastmonth" }, now)).toMatchObject({ from: "2026-11-01", to: "2026-11-30" });
  });
  it("custom ranges are validated, ordered and capped", () => {
    expect(parseRange({ range: "custom", from: "2026-03-10", to: "2026-03-01" }, now)).toMatchObject({ from: "2026-03-01", to: "2026-03-10" });
    expect(parseRange({ range: "custom", from: "nope", to: "x" }, now).to).toBe("2026-12-07");
    const r = parseRange({ range: "custom", from: "2000-01-01", to: "2026-12-07" }, now);
    expect(Date.parse(r.to) - Date.parse(r.from)).toBeLessThanOrEqual(365 * 86_400_000);
    expect(parseRange({ range: "bogus" }, now).key).toBe("30d");
  });
});

import { cairoLocalToIso, isoToCairoLocal } from "@/lib/admin/range";
describe("Cairo local times typed in the admin", () => {
  it("converts winter (UTC+2) and summer (UTC+3) times", () => {
    expect(cairoLocalToIso("2026-12-24T09:00")).toBe("2026-12-24T07:00:00.000Z");
    expect(cairoLocalToIso("2026-07-01T09:00")).toBe("2026-07-01T06:00:00.000Z");
  });
  it("round-trips and rejects junk", () => {
    expect(isoToCairoLocal("2026-12-24T07:00:00.000Z")).toBe("2026-12-24T09:00");
    expect(isoToCairoLocal(cairoLocalToIso("2026-07-01T23:30"))).toBe("2026-07-01T23:30");
    expect(cairoLocalToIso("")).toBeNull();
    expect(cairoLocalToIso("tomorrow")).toBeNull();
    expect(isoToCairoLocal(null)).toBe("");
  });
});
