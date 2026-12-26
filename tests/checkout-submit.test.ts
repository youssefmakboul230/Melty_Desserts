import { describe, expect, it, vi } from "vitest";
import { nextPhotoSource } from "@/lib/store/thumb";
import { forgetOrderKey, orderKey, sendWithRetry } from "@/lib/checkout/submit";

const pause = async () => undefined;
class Mem { m = new Map<string, string>(); getItem = (k: string) => this.m.get(k) ?? null; setItem = (k: string, v: string) => { this.m.set(k, v); }; removeItem = (k: string) => { this.m.delete(k); }; }

describe("sending an order over a bad connection", () => {
  it("tries again after a lost connection and returns the order", async () => {
    const send = vi.fn().mockRejectedValueOnce(new Error("503")).mockResolvedValueOnce({ ok: true });
    expect(await sendWithRetry(send, { pause })).toEqual({ ok: true });
    expect(send).toHaveBeenCalledTimes(2);
  });
  it("gives up instead of waiting for ever", async () => {
    const send = vi.fn(() => new Promise(() => undefined));
    expect(await sendWithRetry(send, { pause, timeoutMs: 5 })).toBeNull();
    expect(send).toHaveBeenCalledTimes(3);
  });
  it("does not repeat a real refusal such as sold out", async () => {
    const send = vi.fn().mockResolvedValue({ ok: false, error: "issues" });
    await sendWithRetry(send, { pause, again: (r: { ok: boolean; error: string }) => r.error === "server" });
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe("order key", () => {
  let n = 0; const fresh = () => `key-${++n}`;
  it("stays the same after a refresh, changes with the order, and is forgotten after success", () => {
    const store = new Mem(); const a = { items: [1], phone: "01000000000" };
    const k = orderKey(a, store, fresh);
    expect(orderKey(a, store, fresh)).toBe(k);
    expect([...store.m.values()].join()).not.toContain("01000000000");
    expect(orderKey({ ...a, items: [2] }, store, fresh)).not.toBe(k);
    const again = orderKey(a, store, fresh); forgetOrderKey(store);
    expect(orderKey(a, store, fresh)).not.toBe(again);
    expect(orderKey(a, null, fresh)).toMatch(/^key-/);
  });
});

describe("photo that does not load", () => {
  it("falls back from the small copy to the full one to storage, then stops", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://db.test");
    const full = "/img/a/b.webp";
    expect([0, 1, 2].map((i) => nextPhotoSource(full, i, true))).toEqual([full, "https://db.test/storage/v1/object/public/product-images/a/b.webp", null]);
    expect(nextPhotoSource(full, 0, false)).toContain("https://db.test");
    vi.unstubAllEnvs();
  });
});
