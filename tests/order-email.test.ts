import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { orderEmail, type OrderEmailInput } from "@/lib/email/order-email";
import { emailConfig, OWNER_EMAIL_KEY, processOrderEmails, type EmailConfig } from "@/server/email/order-emails";
import { FakeDb } from "./support/fake-supabase";

const base: OrderEmailInput = {
  id: "o1", number: "MD-1001", createdAt: "2026-12-29T10:00:00Z", source: "WEBSITE", status: "CONFIRMED", paymentMethod: "COD", paymentStatus: "UNPAID",
  name: "Sara", phone: "+201001234567", whatsapp: null, zone: "المعادي", address: "12 شارع النيل", addressDetails: "الدور 3", notes: "من غير مكسرات", lat: 29.96, lng: 31.25, distanceKm: 7.5,
  items: [{ name: "بوكس ميكس", label: "12 قطعة · بستاشيو، لوتس", sku: "MIX-12", qty: 2, unit: 100, total: 200 }],
  subtotal: 200, deliveryFee: 30, discount: 20, discountCode: "HELLO", loyaltyDiscount: 10, loyaltyPoints: 100, total: 200,
};

describe("owner order email content", () => {
  it("carries every detail in both the HTML and the text version", () => {
    const m = orderEmail(base, "https://melty-eg.com/");
    expect(m.subject).toContain("MD-1001");
    for (const part of [m.html, m.text]) {
      for (const v of ["MD-1001", "Sara", "+201001234567", "المعادي", "12 شارع النيل", "الدور 3", "7.5", "من غير مكسرات", "بوكس ميكس", "12 قطعة", "- بستاشيو", "- لوتس", "MIX-12", "HELLO", "100 نقطة", "الدفع عند الاستلام", "غير مدفوع", "مؤكد", "https://wa.me/201001234567", "maps?q=29.96,31.25", "https://melty-eg.com/ar/admin/orders/o1"]) expect(part).toContain(v);
    }
  });
  it("escapes what customers type and keeps the subject on one line", () => {
    const m = orderEmail({ ...base, name: "<img src=x>\nBcc: a@b.c", notes: `"><script>1</script>` }, "https://x.test");
    expect(m.html).not.toMatch(/<img|<script/);
    expect(m.subject).not.toMatch(/[\r\n]/);
  });
  it("makes no link from a Shopify placeholder phone, and adds the country code to a local one", () => {
    expect(orderEmail({ ...base, phone: "shp-123456789" }, "https://x.test").html).not.toMatch(/wa\.me|tel:/);
    expect(orderEmail({ ...base, phone: "01001234567" }, "https://x.test").html).toContain("wa.me/201001234567");
  });
  it("leaves out what the order does not have", () => {
    const m = orderEmail({ ...base, notes: null, lat: null, lng: null, distanceKm: null, discount: 0, loyaltyDiscount: 0, deliveryFee: 0, addressDetails: null }, "https://x.test");
    expect(m.text).not.toMatch(/ملاحظة|الخريطة|الخصم|خصم النقاط|المسافة|null/);
    expect(m.text).toContain("مجاني");
  });
});

describe("sending", () => {
  const cfg: EmailConfig = { apiKey: "k", to: ["owner@x.test"], from: "Melty <a@x.test>", siteUrl: "https://x.test" };
  const now = Date.parse("2026-12-29T12:00:00Z");
  let fake: FakeDb;
  let db: SupabaseClient;
  const calls: { headers: Record<string, string>; body: { to: string[]; subject: string } }[] = [];
  let reply: () => Response | Promise<Response>;
  const addOrder = (id: string, created = "2026-12-29T11:59:00Z") => fake.rows("orders").push({
    id, order_number: `MD-${id}`, created_at: created, source: "WEBSITE", status: "CONFIRMED", payment_method: "COD", payment_status: "UNPAID", customer_name: "Sara", phone: "+201001234567", address_line: "x",
    subtotal: "100.00", delivery_fee: "0", discount: "0", total: "100.00", order_items: [{ product_name_en: "Box", product_name_ar: null, quantity: 1, unit_price: "100", line_total: "100" }],
  });
  const notes = () => fake.rows("notifications");
  const run = (at = now, limit?: number) => { vi.setSystemTime(at); return processOrderEmails(db, cfg, limit, at); };
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake = new FakeDb(); db = fake as unknown as SupabaseClient; calls.length = 0; reply = () => Response.json({ id: "e" });
    vi.stubGlobal("fetch", async (_u: string, i: RequestInit) => { calls.push({ headers: i.headers as Record<string, string>, body: JSON.parse(String(i.body)) }); return reply(); });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  it("emails a new order once, however often it runs", async () => {
    addOrder("1");
    expect(await run()).toEqual({ sent: 1, retry: 0 });
    expect(await run(now + 60_000)).toEqual({ sent: 0, retry: 0 });
    expect(calls).toHaveLength(1);
    expect(calls[0].body.to).toEqual(["owner@x.test"]);
    expect(notes()[0]).toMatchObject({ status: "SENT", template_key: OWNER_EMAIL_KEY, dedupe_key: "1:owner_order_email" });
  });
  it("two runs at the same moment send one email", async () => {
    addOrder("1");
    vi.setSystemTime(now);
    const r = await Promise.all([processOrderEmails(db, cfg, 4, now), processOrderEmails(db, cfg, 4, now)]);
    expect(r[0].sent + r[1].sent).toBe(1);
    expect(calls).toHaveLength(1);
  });
  it("never emails orders older than 48 hours", async () => {
    addOrder("old", "2026-12-20T00:00:00Z");
    await run();
    expect(calls).toHaveLength(0);
  });
  it("retries a failure when it is due, with the same idempotency key, and records no personal data", async () => {
    addOrder("1");
    reply = () => Response.json({ name: "validation_error", message: "secret owner@x.test" }, { status: 403 });
    expect(await run()).toEqual({ sent: 0, retry: 1 });
    expect(notes()[0]).toMatchObject({ status: "FAILED", last_error: "http_403_validation_error", attempts: 1 });
    await run(now + 30_000);
    expect(calls).toHaveLength(1);
    reply = () => Response.json({ id: "e" });
    expect(await run(now + 61_000)).toEqual({ sent: 1, retry: 0 });
    expect(calls[1].headers["idempotency-key"]).toBe(calls[0].headers["idempotency-key"]);
  });
  it("takes over a send that crashed, but not one still running", async () => {
    addOrder("1");
    reply = () => { throw new Error("down"); };
    await run();
    Object.assign(notes()[0], { status: "SENDING", claimed_at: new Date(now).toISOString() });
    reply = () => Response.json({ id: "e" });
    expect((await run(now + 60_000)).sent).toBe(0);
    expect((await run(now + 6 * 60_000)).sent).toBe(1);
  });
  it("a failing order does not hold back a new one", async () => {
    addOrder("1", "2026-12-29T10:00:00Z");
    reply = () => new Response("x", { status: 500 });
    await run();
    addOrder("2");
    reply = () => Response.json({ id: "e" });
    await run(now + 10 * 60_000, 1);
    expect(calls[1].body.subject).toContain("MD-2");
  });
  it("is off until both settings exist", () => {
    vi.stubEnv("RESEND_API_KEY", ""); vi.stubEnv("ORDER_EMAIL_TO", "a@x.test");
    expect(emailConfig()).toBeNull();
    vi.stubEnv("RESEND_API_KEY", "k"); vi.stubEnv("ORDER_EMAIL_TO", "not-an-email");
    expect(emailConfig()).toBeNull();
    vi.stubEnv("ORDER_EMAIL_TO", " a@x.test , b@x.test ");
    expect(emailConfig()?.to).toEqual(["a@x.test", "b@x.test"]);
  });
});
