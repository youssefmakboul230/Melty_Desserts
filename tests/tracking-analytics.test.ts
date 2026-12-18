import { describe, expect, it } from "vitest";
import { cleanPath, classifyTouch, deviceOf } from "../src/lib/tracking/attribution";
import { allowIngest, isBot, parseBatch } from "../src/lib/tracking/ingest";
import { cairoInstant } from "../src/lib/admin/range";

describe("traffic source detection", () => {
  it("utm parameters win", () => {
    expect(classifyTouch("?utm_source=Instagram&utm_medium=Story&utm_campaign=Eid", "https://l.facebook.com/", "melty-eg.com")).toMatchObject({ source: "instagram", medium: "story", campaign: "eid" });
  });
  it("click ids mean paid traffic", () => {
    expect(classifyTouch("?fbclid=abc", "", "melty-eg.com")).toMatchObject({ source: "facebook", medium: "paid" });
    expect(classifyTouch("?gclid=abc", "", "melty-eg.com")).toMatchObject({ source: "google", medium: "cpc" });
  });
  it("search engines, social sites and other referrers", () => {
    expect(classifyTouch("", "https://www.google.com.eg/", "melty-eg.com")).toMatchObject({ source: "google", medium: "organic" });
    expect(classifyTouch("", "https://l.instagram.com/?u=x", "melty-eg.com")).toMatchObject({ source: "instagram", medium: "social" });
    expect(classifyTouch("", "https://blog.example.org/post", "melty-eg.com")).toMatchObject({ source: "blog.example.org", medium: "referral", referrerHost: "blog.example.org" });
  });
  it("own site or nothing is direct", () => {
    expect(classifyTouch("", "https://melty-eg.com/en", "melty-eg.com")).toMatchObject({ source: "direct", medium: "none", referrerHost: null });
    expect(classifyTouch("", "", "melty-eg.com")).toMatchObject({ source: "direct" });
  });
  it("device sizes and path cleaning (no language, no order numbers)", () => {
    expect([deviceOf(390), deviceOf(800), deviceOf(1440)]).toEqual(["mobile", "tablet", "desktop"]);
    expect(cleanPath("/en/product/milk-bar")).toBe("/product/milk-bar");
    expect(cleanPath("/ar")).toBe("/");
    expect(cleanPath("/en/order/MD-1001")).toBe("/order");
  });
});

describe("collection endpoint rules", () => {
  const ok = { v: "visitor12345", s: "session12345", d: "mobile", l: "en", a: { source: "direct", medium: "none" }, events: [{ id: "event12345", e: "page_view", p: "/" }] };
  it("accepts a good batch", () => { expect(parseBatch(JSON.stringify(ok))?.events).toHaveLength(1); });
  it("rejects bad ids, unknown events, too many events and junk", () => {
    expect(parseBatch(JSON.stringify({ ...ok, v: "x" }))).toBeNull();
    expect(parseBatch(JSON.stringify({ ...ok, events: [{ id: "event12345", e: "hack" }] }))).toBeNull();
    expect(parseBatch(JSON.stringify({ ...ok, events: Array.from({ length: 21 }, (_, i) => ({ id: `event${i}abcdef`, e: "page_view" })) }))).toBeNull();
    expect(parseBatch("not json")).toBeNull();
    expect(parseBatch("x".repeat(20_000))).toBeNull();
  });
  it("drops bots and rate-limits one address", () => {
    expect(isBot("Mozilla/5.0 (compatible; Googlebot/2.1)")).toBe(true);
    expect(isBot("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) AppleWebKit/605.1.15 Safari/604.1")).toBe(false);
    expect(isBot(null)).toBe(true);
    const t0 = 1_000_000;
    const results = Array.from({ length: 130 }, () => allowIngest("1.2.3.4", 120, 60_000, t0));
    expect(results.filter(Boolean)).toHaveLength(120);
    expect(allowIngest("1.2.3.4", 120, 60_000, t0 + 61_000)).toBe(true);
  });
  it("Cairo day boundaries", () => {
    expect(cairoInstant("2026-12-20")).toBe("2026-12-19T22:00:00.000Z");   // winter, UTC+2
    expect(cairoInstant("2026-07-20")).toBe("2026-07-19T21:00:00.000Z");   // summer, UTC+3
  });
});
