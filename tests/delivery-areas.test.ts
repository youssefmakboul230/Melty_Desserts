import { describe, expect, it } from "vitest";
import { groupAreas } from "@/lib/checkout/areas";
import type { ZoneView } from "@/server/delivery";

const zone = (id: string, governorate: ZoneView["governorate"], name: string): ZoneView => ({ id, governorate, name, fee: 50, freeFrom: null, minMinutes: null, maxMinutes: null });

describe("groupAreas", () => {
  it("splits areas by governorate in a fixed order, alphabetical inside", () => {
    const g = groupAreas([zone("1", "GIZA", "الهرم"), zone("2", "CAIRO", "حلوان"), zone("3", "CAIRO", "المعادي"), zone("4", null, "الإسكندرية")], "ar");
    expect(g.map((x) => [x.key, x.zones.map((z) => z.id)])).toEqual([["CAIRO", ["3", "2"]], ["GIZA", ["1"]], ["OTHER", ["4"]]]);
  });
  it("leaves out empty governorates", () => {
    expect(groupAreas([zone("1", "GIZA", "Haram")], "en").map((x) => x.key)).toEqual(["GIZA"]);
  });
});
