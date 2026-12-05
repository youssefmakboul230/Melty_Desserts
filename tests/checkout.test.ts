import { describe, expect, it } from "vitest";
import { checkoutSchema } from "../src/lib/checkout/schema";
import { normalizePhone, waDigits } from "../src/lib/checkout/phone";
import { detectImage, MAX_PROOF_BYTES } from "../src/lib/checkout/proof-file";
import { makeOrderToken, verifyOrderToken, safeEqual, hashToken, ORDER_NUMBER_RE } from "../src/lib/checkout/token";

describe("phone normalization", () => {
  it("accepts Egyptian mobiles in every common format", () => {
    for (const v of ["01001234567", "+201001234567", "201001234567", "0100 123 4567", "0100-123-4567", "00201001234567", "٠١٠٠١٢٣٤٥٦٧"]) expect(normalizePhone(v), v).toBe("+201001234567");
    expect(normalizePhone("01112345678")).toBe("+201112345678");
    expect(normalizePhone("01212345678")).toBe("+201212345678");
    expect(normalizePhone("01512345678")).toBe("+201512345678");
  });
  it("accepts other countries only with +country code, and rejects junk", () => {
    expect(normalizePhone("+966501234567")).toBe("+966501234567");
    for (const v of ["", "123", "01301234567", "0100123456", "abc", "+0123456789", "966501234567x"]) expect(normalizePhone(v), v).toBeNull();
  });
  it("builds wa.me digits", () => expect(waDigits("+201001234567")).toBe("201001234567"));
});

describe("checkout input validation", () => {
  const ok = { name: "Sara Ahmed", phone: "01001234567", zoneId: "00000000-0000-4000-8000-000000000001", addressLine: "12 Nile St", paymentMethod: "COD", items: [{ variantId: "00000000-0000-4000-8000-000000000002", qty: 2 }], locale: "ar", idempotencyKey: "abcdefgh12" };
  it("normalizes the phone and accepts a valid order", () => {
    const r = checkoutSchema.safeParse(ok);
    expect(r.success && r.data.phone).toBe("+201001234567");
  });
  it("only COD and InstaPay exist", () => {
    for (const m of ["CARD", "cod", "", "PAYPAL"]) expect(checkoutSchema.safeParse({ ...ok, paymentMethod: m }).success, m).toBe(false);
    expect(checkoutSchema.safeParse({ ...ok, paymentMethod: "INSTAPAY" }).success).toBe(true);
  });
  it("rejects bad input", () => {
    const bad: Record<string, unknown>[] = [
      { name: "A" }, { phone: "123" }, { whatsapp: "nope" }, { zoneId: "x" }, { addressLine: "x" }, { items: [] }, { items: [{ variantId: "x", qty: 1 }] },
      { items: [{ variantId: ok.items[0].variantId, qty: 0 }] }, { items: [{ variantId: ok.items[0].variantId, qty: 100 }] },
      { notes: "n".repeat(501) }, { code: "bad code!" }, { locale: "fr" }, { idempotencyKey: "short" }, { website: "http://spam" },
    ];
    for (const b of bad) expect(checkoutSchema.safeParse({ ...ok, ...b }).success, JSON.stringify(b)).toBe(false);
  });
  it("ignores any price a client tries to send", () => {
    const r = checkoutSchema.safeParse({ ...ok, total: 1, items: [{ ...ok.items[0], price: 0.01 }] });
    expect(r.success).toBe(true);
    expect(r.success && JSON.stringify(r.data)).not.toMatch(/price|total/);
  });
});

describe("payment proof file checks", () => {
  const bytes = (...h: number[]) => new Uint8Array([...h, ...new Array(Math.max(0, 16 - h.length)).fill(0)]);
  it("detects real images by content, not by name or declared type", () => {
    expect(detectImage(bytes(0xff, 0xd8, 0xff, 0xe0))?.mime).toBe("image/jpeg");
    expect(detectImage(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))?.ext).toBe("png");
    const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50, 0, 0]);
    expect(detectImage(webp)?.mime).toBe("image/webp");
  });
  it("rejects scripts, html, pdf, svg, and tiny files", () => {
    const enc = (s: string) => new TextEncoder().encode(s.padEnd(20, " "));
    for (const s of ["<script>alert(1)</script>", "<svg xmlns='x'></svg>", "<!DOCTYPE html>", "%PDF-1.7 something", "GIF89a......"]) expect(detectImage(enc(s)), s).toBeNull();
    expect(detectImage(new Uint8Array([0xff, 0xd8, 0xff]))).toBeNull();
  });
  it("size cap is 10 MB", () => expect(MAX_PROOF_BYTES).toBe(10 * 1024 * 1024));
});

describe("guest order links", () => {
  it("are stable per order, differ between orders, and fail for tampering or another secret", async () => {
    const a = await makeOrderToken("MD-10001", "secret");
    expect(a).toBe(await makeOrderToken("MD-10001", "secret"));
    expect(a).not.toBe(await makeOrderToken("MD-10002", "secret"));
    expect(a).not.toBe(await makeOrderToken("MD-10001", "other"));
    expect(await verifyOrderToken("MD-10001", a, "secret")).toBe(true);
    expect(await verifyOrderToken("MD-10002", a, "secret")).toBe(false);
    expect(await verifyOrderToken("MD-10001", a.slice(0, -1) + (a.endsWith("A") ? "B" : "A"), "secret")).toBe(false);
    expect(await verifyOrderToken("MD-10001", "", "secret")).toBe(false);
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
  it("hashes tokens and compares in constant time", async () => {
    expect(await hashToken("x")).toMatch(/^[0-9a-f]{64}$/);
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "ab")).toBe(false);
  });
  it("order numbers are validated before any lookup", () => {
    expect(ORDER_NUMBER_RE.test("MD-10001")).toBe(true);
    for (const v of ["md-10001", "MD-1", "MD-10001' or 1=1", "../x", "MD-"]) expect(ORDER_NUMBER_RE.test(v), v).toBe(false);
  });
});
