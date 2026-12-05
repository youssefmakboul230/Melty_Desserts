import { describe, expect, it } from "vitest";
import { routing, isRtl } from "@/i18n/routing";
import ar from "../messages/ar.json";
import en from "../messages/en.json";

describe("i18n foundation", () => {
  it("supports exactly Arabic and English", () => {
    expect([...routing.locales].sort()).toEqual(["ar", "en"]);
  });
  it("only Arabic is RTL", () => {
    expect(isRtl("ar")).toBe(true);
    expect(isRtl("en")).toBe(false);
  });
  it("Arabic and English message keys match", () => {
    const keys = (o: object, p = ""): string[] =>
      Object.entries(o).flatMap(([k, v]) =>
        typeof v === "object" ? keys(v, p + k + ".") : [p + k],
      );
    expect(keys(ar).sort()).toEqual(keys(en).sort());
  });
});
