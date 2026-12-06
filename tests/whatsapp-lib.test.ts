import { describe, expect, it } from "vitest";
import { downloadMedia, readConfig, sendTemplate, sendText } from "@/lib/whatsapp/client";
import { classify, extractOrderNumber } from "@/lib/whatsapp/intent";
import { parseWebhook } from "@/lib/whatsapp/parse";
import { backoffMinutes, windowOpen } from "@/lib/whatsapp/retry";
import { safeEqual, signBody, verifySignature } from "@/lib/whatsapp/signature";
import { placeholderOrder, render, templateParams } from "@/lib/whatsapp/templates";

describe("webhook signature", () => {
  const secret = "app-secret-123"; const body = JSON.stringify({ a: 1 });
  it("accepts the correct signature", async () => expect(await verifySignature(body, await signBody(body, secret), secret)).toBe(true));
  it("rejects a tampered body, wrong secret, missing/malformed header and an empty secret", async () => {
    const sig = await signBody(body, secret);
    expect(await verifySignature(body + " ", sig, secret)).toBe(false);
    expect(await verifySignature(body, sig, "other")).toBe(false);
    expect(await verifySignature(body, null, secret)).toBe(false);
    expect(await verifySignature(body, "sha256=zz", secret)).toBe(false);
    expect(await verifySignature(body, sig.replace("sha256=", ""), secret)).toBe(false);
    const fake = `sha256=${"0".repeat(64)}`;
    expect(await verifySignature(body, fake, "")).toBe(false);
    expect(await verifySignature(body, fake, undefined)).toBe(false);
  });
  it("matches Meta's documented HMAC-SHA256 format (known vector)", async () => {
    expect(await signBody("The quick brown fox jumps over the lazy dog", "key")).toBe("sha256=f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8");
  });
  it("safeEqual is exact", () => { expect(safeEqual("abc", "abc")).toBe(true); expect(safeEqual("abc", "abd")).toBe(false); expect(safeEqual("abc", "abcd")).toBe(false); });
});

const payload = (value: object) => ({ object: "whatsapp_business_account", entry: [{ id: "1", changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { phone_number_id: "555" }, ...value } }] }] });
describe("webhook parsing", () => {
  it("reads text, image, button messages and contact names", () => {
    const r = parseWebhook(payload({
      contacts: [{ wa_id: "201001234567", profile: { name: "Sara" } }],
      messages: [
        { from: "201001234567", id: "wamid.1", timestamp: "1700000000", type: "text", text: { body: "Hello" } },
        { from: "201001234567", id: "wamid.2", timestamp: "1700000001", type: "image", image: { id: "9001", mime_type: "image/jpeg", caption: "MD-10005" } },
        { from: "201001234567", id: "wamid.3", timestamp: "1700000002", type: "button", button: { text: "Yes" } },
        { from: "201001234567", id: "wamid.4", timestamp: "1700000003", type: "location", location: { latitude: 1, longitude: 2 } },
      ] }));
    expect(r.messages.map((m) => [m.id, m.type, m.text, m.mediaId, m.caption, m.name])).toEqual([
      ["wamid.1", "text", "Hello", null, null, "Sara"], ["wamid.2", "image", null, "9001", "MD-10005", "Sara"], ["wamid.3", "button", "Yes", null, null, "Sara"], ["wamid.4", "location", null, null, null, "Sara"]]);
  });
  it("reads delivery statuses and failure reasons", () => {
    const r = parseWebhook(payload({ statuses: [{ id: "wamid.9", status: "delivered", recipient_id: "2010", timestamp: "1" }, { id: "wamid.8", status: "failed", recipient_id: "2010", timestamp: "2", errors: [{ code: 131047, title: "Re-engagement message" }] }, { id: "x", status: "weird" }] }));
    expect(r.statuses).toHaveLength(2);
    expect(r.statuses[1]).toMatchObject({ status: "failed", error: "131047 Re-engagement message" });
  });
  it("ignores garbage, other objects, other phone numbers and bad senders without throwing", () => {
    for (const b of [null, undefined, 5, "x", [], {}, { object: "page" }, { object: "whatsapp_business_account", entry: "no" }, { object: "whatsapp_business_account", entry: [null, { changes: [1] }] }]) expect(parseWebhook(b)).toEqual({ messages: [], statuses: [] });
    expect(parseWebhook(payload({ messages: [{ from: "201001234567", id: "a", type: "text", text: { body: "x" } }] }), "999").messages).toHaveLength(0);
    expect(parseWebhook(payload({ messages: [{ from: "not-a-number", id: "a", type: "text", text: { body: "x" } }, { from: "201001234567", type: "text" }] })).messages).toHaveLength(0);
  });
  it("caps very long text", () => {
    expect(parseWebhook(payload({ messages: [{ from: "201001234567", id: "a", type: "text", text: { body: "x".repeat(10000) } }] })).messages[0].text).toHaveLength(4096);
  });
});

describe("understanding customer messages", () => {
  const k = (s: string) => classify(s).kind;
  it("menu numbers and keywords in English and Arabic", () => {
    expect(k("1")).toBe("status"); expect(k("١")).toBe("status"); expect(k("2")).toBe("human"); expect(k("٢")).toBe("human");
    expect(k("where is my order")).toBe("status"); expect(k("حالة الطلب")).toBe("status"); expect(k("فين طلبي")).toBe("status");
    expect(k("I want to talk to a person")).toBe("human"); expect(k("عايز اتكلم مع موظف")).toBe("human"); expect(k("customer support")).toBe("human");
    expect(k("hello")).toBe("greeting"); expect(k("السلام عليكم")).toBe("greeting"); expect(k("مرحبا")).toBe("greeting");
    expect(k("do you have vegan cakes?")).toBe("unknown"); expect(k("")).toBe("unknown");
  });
  it("finds order numbers in any style", () => {
    expect(extractOrderNumber("my order md-10005 please")).toBe("MD-10005");
    expect(extractOrderNumber("MD 10005")).toBe("MD-10005");
    expect(extractOrderNumber("طلب MD-١٠٠٠٥")).toBe("MD-10005");
    expect(extractOrderNumber("no number")).toBeNull();
    expect(classify("MD-10005").orderNumber).toBe("MD-10005");
  });
});

describe("templates and retries", () => {
  it("renders placeholders and builds ordered template parameters", () => {
    const body = "Hello {name}, order {order_number} total {total}. Bye {name}";
    expect(render(body, { name: "Sara", order_number: "MD-1", total: 100 })).toBe("Hello Sara, order MD-1 total 100. Bye Sara");
    expect(placeholderOrder(body)).toEqual(["name", "order_number", "total"]);
    expect(templateParams(body, { name: "Sara", order_number: "MD-1" })).toEqual(["Sara", "MD-1", "-"]);
    expect(templateParams("{name}", { name: "a\nb" })).toEqual(["a b"]);
  });
  it("backs off and respects the 24h window", () => {
    expect([1, 2, 3, 4, 5, 9].map(backoffMinutes)).toEqual([1, 5, 15, 60, 240, 240]);
    const now = Date.parse("2026-12-10T12:00:00Z");
    expect(windowOpen("2026-12-10T00:00:00Z", now)).toBe(true);
    expect(windowOpen("2026-12-09T11:59:00Z", now)).toBe(false);
    expect(windowOpen(null, now)).toBe(false); expect(windowOpen("nonsense", now)).toBe(false);
  });
});

describe("Cloud API client (fake network)", () => {
  const cfg = { token: "TKN", phoneNumberId: "555", version: "v21.0" };
  const reply = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
  it("reads config only when complete", () => {
    expect(readConfig({})).toBeNull(); expect(readConfig({ WHATSAPP_ACCESS_TOKEN: "t" })).toBeNull(); expect(readConfig({ WHATSAPP_ACCESS_TOKEN: "t", WHATSAPP_PHONE_NUMBER_ID: "abc" })).toBeNull();
    expect(readConfig({ WHATSAPP_ACCESS_TOKEN: "t", WHATSAPP_PHONE_NUMBER_ID: "123" })).toEqual({ token: "t", phoneNumberId: "123", version: "v21.0" });
    expect(readConfig({ WHATSAPP_ACCESS_TOKEN: "t", WHATSAPP_PHONE_NUMBER_ID: "123", WHATSAPP_API_VERSION: "v22.0" })?.version).toBe("v22.0");
  });
  it("sends text with the bearer token and returns the message id", async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const f = (async (url: string, init: RequestInit) => { seen = { url, init }; return new Response(JSON.stringify({ messages: [{ id: "wamid.ABC" }] }), { status: 200 }); }) as unknown as typeof fetch;
    expect(await sendText(cfg, "201001234567", "hi", f)).toEqual({ ok: true, id: "wamid.ABC" });
    expect(seen!.url).toBe("https://graph.facebook.com/v21.0/555/messages");
    expect((seen!.init.headers as Record<string, string>).authorization).toBe("Bearer TKN");
    expect(JSON.parse(seen!.init.body as string)).toMatchObject({ to: "201001234567", type: "text", text: { body: "hi" } });
  });
  it("sends templates with body parameters", async () => {
    let body: { template: { name: string; language: { code: string }; components?: { parameters: { text: string }[] }[] } } | null = null;
    const f = (async (_u: string, init: RequestInit) => { body = JSON.parse(init.body as string); return new Response(JSON.stringify({ messages: [{ id: "w" }] }), { status: 200 }); }) as unknown as typeof fetch;
    await sendTemplate(cfg, "2010", "order_ready", "ar", ["Sara", "MD-1"], f);
    expect(body!.template).toMatchObject({ name: "order_ready", language: { code: "ar" } });
    expect(body!.template.components![0].parameters.map((p) => p.text)).toEqual(["Sara", "MD-1"]);
  });
  it("marks server errors and rate limits retryable, auth/template errors permanent", async () => {
    expect(await sendText(cfg, "1", "x", reply(500, { error: { message: "boom" } }))).toMatchObject({ ok: false, retryable: true });
    expect(await sendText(cfg, "1", "x", reply(429, {}))).toMatchObject({ retryable: true });
    expect(await sendText(cfg, "1", "x", reply(401, { error: { code: 190, message: "Invalid token" } }))).toMatchObject({ retryable: false, code: 190 });
    expect(await sendText(cfg, "1", "x", reply(400, { error: { code: 131047, message: "Re-engagement" } }))).toMatchObject({ retryable: false, code: 131047 });
    expect(await sendText(cfg, "1", "x", (async () => { throw new Error("offline"); }) as unknown as typeof fetch)).toMatchObject({ retryable: true });
    expect(await sendText(cfg, "1", "x", reply(200, {}))).toMatchObject({ ok: false });
  });
  it("downloads media in two steps, refuses oversize and foreign hosts", async () => {
    const f = (async (url: string) => {
      if (url.includes("/9001")) return new Response(JSON.stringify({ url: "https://lookaside.fbsbx.com/x", mime_type: "image/png", file_size: 10 }), { status: 200 });
      if (url.includes("/9002")) return new Response(JSON.stringify({ url: "https://evil.example.com/x", file_size: 10 }), { status: 200 });
      if (url.includes("/9003")) return new Response(JSON.stringify({ url: "https://lookaside.fbsbx.com/x", file_size: 99999999 }), { status: 200 });
      return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
    }) as unknown as typeof fetch;
    expect(await downloadMedia(cfg, "9001", 1000, f)).toMatchObject({ ok: true, mime: "image/png" });
    expect(await downloadMedia(cfg, "9002", 1000, f)).toMatchObject({ ok: false, error: "unexpected media host" });
    expect(await downloadMedia(cfg, "9003", 1000, f)).toMatchObject({ ok: false, error: "too_big" });
    expect(await downloadMedia(cfg, "../etc", 1000, f)).toMatchObject({ ok: false });
  });
});
