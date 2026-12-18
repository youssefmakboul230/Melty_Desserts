import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildEvent, normPhone, splitName, type EventBundle } from "@/lib/meta/payload";

const h = (v: string) => createHash("sha256").update(v).digest("hex");
const bundle = (over: Partial<EventBundle> = {}): EventBundle => ({
  event_id: "purchase_MD-1001", event_name: "Purchase", event_time: 1_800_000_000,
  order: { number: "MD-1001", total: "230.00", name: "  Sara   AHMED Hassan ", phone: "+201001234567" },
  items: [{ variant_id: "v1", qty: 2 }, { variant_id: "v2", qty: 1 }],
  ctx: { consent: true, fbp: "fb.1.1.1", fbc: "fb.1.2.abc", client_ip: "1.2.3.4", client_user_agent: "UA/1", source_url: "https://shop.test/en/checkout" },
  ...over,
});

describe("Conversions API payload", () => {
  it("normalises then hashes phone and names; sends IP, browser, fbp and fbc unhashed", async () => {
    const e = (await buildEvent(bundle())) as { user_data: Record<string, unknown> };
    expect(e.user_data.ph).toEqual([h("201001234567")]);
    expect(e.user_data.fn).toEqual([h("sara")]);
    expect(e.user_data.ln).toEqual([h("hassan")]);
    expect(e.user_data.country).toEqual([h("eg")]);
    expect(e.user_data).toMatchObject({ client_ip_address: "1.2.3.4", client_user_agent: "UA/1", fbp: "fb.1.1.1", fbc: "fb.1.2.abc" });
  });
  it("carries the shared event id, name, the real total, EGP and the items", async () => {
    const e = (await buildEvent(bundle())) as Record<string, unknown> & { custom_data: Record<string, unknown> };
    expect(e).toMatchObject({ event_name: "Purchase", event_id: "purchase_MD-1001", action_source: "website", event_time: 1_800_000_000, event_source_url: "https://shop.test/en/checkout" });
    expect(e.custom_data).toEqual({ value: 230, currency: "EGP", order_id: "MD-1001", content_type: "product", content_ids: ["v1", "v2"], num_items: 3 });
  });
  it("never contains the raw phone or name", async () => {
    const s = JSON.stringify(await buildEvent(bundle()));
    expect(s).not.toMatch(/201001234567|sara|ahmed|hassan/i);
  });
  it("leaves out fields it does not have instead of sending empty ones", async () => {
    const e = (await buildEvent(bundle({ ctx: { consent: true, fbp: null, fbc: null, client_ip: null, client_user_agent: null, source_url: null }, order: { number: "MD-2", total: 10, name: "Sara", phone: "abc" } }))) as { user_data: Record<string, unknown> } & Record<string, unknown>;
    expect(Object.keys(e.user_data).sort()).toEqual(["country", "fn"]);
    expect(e).not.toHaveProperty("event_source_url");
  });
  it("phone and name helpers", () => {
    expect(normPhone("+20 100 123 4567")).toBe("201001234567");
    expect(normPhone("123")).toBeNull();
    expect(splitName("Sara")).toEqual({ first: "sara" });
    expect(splitName("")).toEqual({});
  });
});
