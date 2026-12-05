import { describe, expect, it } from "vitest";
import { cairoDayStart, csvCell, parseFilters } from "../src/lib/admin/order-filters";

describe("order list filters come from the URL, so they are whitelisted", () => {
  it("drops unknown enum values and bad dates, clamps the page", () => {
    const f = parseFilters({ status: "HACKED", method: "COD", pay: "x", source: "WEBSITE", from: "2026-13-xx", to: "2026-12-05", page: "-3" });
    expect(f).toMatchObject({ status: "", method: "COD", pay: "", source: "WEBSITE", from: "", to: "2026-12-05", page: 1 });
  });
  it("strips characters that could alter the PostgREST or() filter", () => {
    const q = parseFilters({ q: "a,b(c)%d*e" }).q;
    for (const ch of [",", "(", ")", "%", "*"]) expect(q).not.toContain(ch);
  });
});

describe("Cairo day boundaries", () => {
  it("winter is UTC+2, summer is UTC+3", () => {
    expect(cairoDayStart("2026-12-05")).toBe("2026-12-04T22:00:00.000Z");
    expect(cairoDayStart("2026-07-10")).toBe("2026-07-09T21:00:00.000Z");
  });
  it("can step to the next day", () => {
    expect(cairoDayStart("2026-12-05", 1)).toBe("2026-12-05T22:00:00.000Z");
  });
});

describe("CSV cells", () => {
  it("quotes and neutralises spreadsheet formulas", () => {
    expect(csvCell('He said "hi"')).toBe('"He said ""hi"""');
    expect(csvCell("=HYPERLINK(1)")).toBe(`"'=HYPERLINK(1)"`);
    expect(csvCell(null)).toBe('""');
  });
});
