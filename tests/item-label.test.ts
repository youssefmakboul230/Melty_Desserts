import { describe, expect, it } from "vitest";
import { splitItemLabel } from "@/lib/item-label";

describe("the text of an order line", () => {
  it("separates the size from the chosen pieces", () => {
    expect(splitItemLabel("Box of 12 · Dark Hearts – Almond ×2, Milk Roses – Plain ×10")).toEqual({ size: "Box of 12", choices: [{ n: 2, name: "Dark Hearts – Almond" }, { n: 10, name: "Milk Roses – Plain" }] });
    expect(splitItemLabel("علبة ١٢ قطعة · قلوب دارك – لوز ×12")).toEqual({ size: "علبة ١٢ قطعة", choices: [{ n: 12, name: "قلوب دارك – لوز" }] });
    expect(splitItemLabel("Small · 4 pops · A ×3, B ×1").size).toBe("Small · 4 pops");
    expect(splitItemLabel("A ×1، B ×1")).toEqual({ size: null, choices: [{ n: 1, name: "A" }, { n: 1, name: "B" }] });
  });
  it("lists mixes that are not counted, and leaves plain sizes whole", () => {
    expect(splitItemLabel("Small · Berry Jewels Candy, Cola Club Candy")).toEqual({ size: "Small", choices: [{ n: null, name: "Berry Jewels Candy" }, { n: null, name: "Cola Club Candy" }] });
    for (const size of ["Medium · 8 pops", "Small", "6"]) expect(splitItemLabel(size)).toEqual({ size, choices: [] });
    expect(splitItemLabel(null)).toEqual({ size: null, choices: [] });
  });
});
