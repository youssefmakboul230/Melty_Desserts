import { describe, expect, it } from "vitest";
import { parseMixChoice } from "../src/lib/store/mix-choice";

describe("parseMixChoice", () => {
  it("reads shape, chocolate and filling from the slug", () => {
    expect(parseMixChoice("mix-roses-milk-almond-cream")).toEqual({ shape: "roses", chocolate: "milk", filling: "almond-cream" });
    expect(parseMixChoice("mix-squares-white-hazelnut")).toEqual({ shape: "squares", chocolate: "white", filling: "hazelnut" });
  });
  it("returns null for anything else (the box itself, other boxes, junk)", () => {
    for (const slug of ["mix-box", "mix-hearts-box", "milk-hearts-box", "box-choice-md-almond", "mix-stars-milk-almond", "mix-roses-pink-almond", "mix-roses-milk-"]) expect(parseMixChoice(slug), slug).toBeNull();
  });
});
