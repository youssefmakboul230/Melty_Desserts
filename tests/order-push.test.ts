import { createDecipheriv, createECDH, createPublicKey, hkdfSync, verify } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { orderPushMessage } from "@/lib/push/order-message";
import { subscriptionSchema, type PushSubscriptionData } from "@/lib/push/subscription";
import { DEVICE_KEY, ORDER_PUSH_KEY, processOrderPushes, removeDevice, saveDevice } from "@/server/push/order-push";
import { encrypt, vapidHeader, vapidKeys } from "@/server/push/web-push";
import { FakeDb } from "./support/fake-supabase";

/** A browser: makes a subscription and can read what is sent to it. */
function phone(name: string) {
  const ecdh = createECDH("prime256v1"); const pub = ecdh.generateKeys(); const auth = Buffer.alloc(16, name);
  const sub: PushSubscriptionData = { endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, keys: { p256dh: pub.toString("base64url"), auth: auth.toString("base64url") } };
  const read = (body: Uint8Array) => {
    const b = Buffer.from(body); const salt = b.subarray(0, 16); const theirs = b.subarray(21, 86); const sealed = b.subarray(86);
    const h = (ikm: Uint8Array, s: Uint8Array, info: Uint8Array | string, n: number) => Buffer.from(hkdfSync("sha256", ikm, s, info, n));
    const ikm = h(ecdh.computeSecret(theirs), auth, Buffer.concat([Buffer.from("WebPush: info\0"), pub, theirs]), 32);
    const d = createDecipheriv("aes-128-gcm", h(ikm, salt, "Content-Encoding: aes128gcm\0", 16), h(ikm, salt, "Content-Encoding: nonce\0", 12));
    d.setAuthTag(sealed.subarray(-16));
    return JSON.parse(Buffer.concat([d.update(sealed.subarray(0, -16)), d.final()]).subarray(0, -1).toString());
  };
  return { sub, read };
}

describe("web push protocol", () => {
  it("encrypts the RFC 8291 example byte for byte", () => {
    const u = (s: string) => Buffer.from(s, "base64url");
    const out = encrypt(
      { endpoint: "https://push.example.net/x", keys: { p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" } }, // gitleaks:allow (public example from RFC 8291, not a secret)
      "When I grow up, I want to be a watermelon", { privateKey: u("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"), salt: u("DGv6ra1nlYgDCS1FRnbzlw") });
    expect(out.toString("base64url")).toBe("DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN");
  });
  it("signs for the push service that gets the message, with a key that stays the same for the same secret", async () => {
    const k = vapidKeys("secret-a");
    expect(vapidKeys("secret-b").publicKey).not.toBe(k.publicKey);
    const [, t, key] = /^vapid t=(.+), k=(.+)$/.exec(await vapidHeader("https://fcm.googleapis.com/fcm/send/x", k, "https://melty-eg.com", 0))!;
    const [h, p, s] = t.split(".");
    const raw = Buffer.from(key, "base64url");
    const pub = createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: raw.subarray(1, 33).toString("base64url"), y: raw.subarray(33).toString("base64url") } });
    expect(verify("sha256", Buffer.from(`${h}.${p}`), { key: pub, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url"))).toBe(true);
    expect(JSON.parse(Buffer.from(p, "base64url").toString())).toEqual({ aud: "https://fcm.googleapis.com", exp: 43200, sub: "https://melty-eg.com" });
  });
  it("accepts only real push services as an address", () => {
    const { sub } = phone("a");
    const ok = (endpoint: string) => subscriptionSchema.safeParse({ ...sub, endpoint }).success;
    for (const e of [sub.endpoint, "https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/x", "https://db5p.notify.windows.com/w/?token=x"]) expect(ok(e)).toBe(true);
    for (const e of ["http://fcm.googleapis.com/x", "https://evil.test/x", "https://fcm.googleapis.com.evil.test/x", "https://evilpush.apple.com.x/x", "https://fcm.googleapis.com:8443/x", "https://127.0.0.1/", "x"]) expect(ok(e)).toBe(false);
    expect(subscriptionSchema.safeParse({ ...sub, keys: { ...sub.keys, auth: "AAAA" } }).success).toBe(false);
  });
});

describe("order notifications", () => {
  const now = Date.parse("2027-01-02T12:00:00Z");
  let fake: FakeDb; let db: SupabaseClient;
  let status: Record<string, number>;
  const calls: { to: string; body: Uint8Array; headers: Record<string, string> }[] = [];
  const addOrder = (id: string, created = now) => fake.rows("orders").push({ id, order_number: `MD-${id}`, created_at: new Date(created).toISOString(), customer_name: "Sara", delivery_zone_name: "المعادي", total: "430.00", payment_method: "COD", order_items: [{ product_name_ar: "كوكي بوبس", product_name_en: "Cookie pops", quantity: 2 }] });
  const run = (at = now) => { vi.setSystemTime(at); return processOrderPushes(db, 2, at); };
  const devices = () => fake.rows("notifications").filter((n) => n.template_key === DEVICE_KEY);
  const notes = () => fake.rows("notifications").filter((n) => n.template_key === ORDER_PUSH_KEY);
  const a = phone("a"); const b = phone("b");

  beforeEach(() => {
    vi.useFakeTimers(); vi.setSystemTime(now - 3600_000);
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("SUPABASE_SECRET_KEY", "test-secret");
    fake = new FakeDb(); db = fake as unknown as SupabaseClient; calls.length = 0; status = {};
    fake.rows("profiles").push({ id: "u1", is_active: true }, { id: "u2", is_active: true });
    vi.stubGlobal("fetch", async (u: string, i: RequestInit) => { const to = u.split("/").pop()!; calls.push({ to, body: i.body as Uint8Array, headers: i.headers as Record<string, string> }); return new Response(null, { status: status[to] ?? 201 }); });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  it("sends and records nothing while no phone is turned on", async () => {
    addOrder("1");
    expect(await run()).toEqual({ sent: 0, retry: 0 });
    expect(fake.rows("notifications")).toHaveLength(0);
  });
  it("sends a new order once to every phone, readable only by that phone", async () => {
    await saveDevice(db, "u1", a.sub); await saveDevice(db, "u2", b.sub);
    addOrder("1");
    expect(await run()).toEqual({ sent: 1, retry: 0 });
    expect(await run(now + 60_000)).toEqual({ sent: 0, retry: 0 });
    expect(calls.map((c) => c.to).sort()).toEqual(["a", "b"]);
    const mine = calls.find((c) => c.to === "a")!;
    expect(a.read(mine.body)).toMatchObject({ url: "/ar/admin/orders/1", tag: "order-1" });
    expect(() => b.read(mine.body)).toThrow();
    expect(mine.headers).toMatchObject({ urgency: "high", ttl: "86400" });
  });
  it("two runs at the same moment notify once", async () => {
    await saveDevice(db, "u1", a.sub); addOrder("1"); vi.setSystemTime(now);
    const r = await Promise.all([processOrderPushes(db, 2, now), processOrderPushes(db, 2, now)]);
    expect(r[0].sent + r[1].sent).toBe(1);
    expect(calls).toHaveLength(1);
  });
  it("does not send orders from before the phone was turned on", async () => {
    addOrder("old", now - 2 * 3600_000);
    await saveDevice(db, "u1", a.sub);
    await run();
    expect(calls).toHaveLength(0);
  });
  it("retries only the phone that failed", async () => {
    await saveDevice(db, "u1", a.sub); await saveDevice(db, "u2", b.sub);
    addOrder("1"); status.b = 500;
    expect(await run()).toEqual({ sent: 0, retry: 1 });
    expect(notes()[0]).toMatchObject({ status: "FAILED", last_error: "http_500" });
    status.b = 201;
    expect(await run(now + 61_000)).toEqual({ sent: 1, retry: 0 });
    expect(calls.map((c) => c.to).sort()).toEqual(["a", "b", "b"]);
  });
  it("forgets a phone the push service no longer knows", async () => {
    await saveDevice(db, "u1", a.sub); await saveDevice(db, "u2", b.sub);
    addOrder("1"); status.a = 410;
    expect(await run()).toEqual({ sent: 1, retry: 0 });
    expect(devices()).toHaveLength(1);
  });
  it("sends nothing to staff whose account was stopped", async () => {
    await saveDevice(db, "u1", a.sub);
    fake.rows("profiles")[0].is_active = false; addOrder("1");
    await run();
    expect(calls).toHaveLength(0);
  });
  it("keeps one row per phone, and turning off removes it", async () => {
    await saveDevice(db, "u1", a.sub); const created = devices()[0].created_at;
    vi.setSystemTime(now); await saveDevice(db, "u2", a.sub);
    expect(devices()).toHaveLength(1);
    expect(devices()[0]).toMatchObject({ user_id: "u2", created_at: created, status: "PENDING" });
    await removeDevice(db, a.sub.endpoint);
    expect(devices()).toHaveLength(0);
  });
  it("stays short however much the customer typed", () => {
    const m = orderPushMessage({ id: "1", number: "MD-1", name: "س".repeat(5000), zone: null, total: 430, paymentMethod: "INSTAPAY", items: Array.from({ length: 50 }, () => ({ name: "ن".repeat(500), qty: 1 })) });
    expect(Buffer.byteLength(JSON.stringify(m))).toBeLessThan(2000);
    expect(m.body).toContain("+46");
  });
});
