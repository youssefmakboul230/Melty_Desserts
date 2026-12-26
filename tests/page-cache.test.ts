import { describe, expect, it, vi } from "vitest";
import { isPhotoPath, pageKey, servePage, servePhoto } from "../cloudflare/cache.mjs";

const SITE = "https://melty-eg.com";
const req = (path: string, headers: Record<string, string> = {}, method = "GET") => new Request(SITE + path, { headers, method });
class FakeCache {
  map = new Map<string, { body: string; headers: [string, string][]; status: number }>();
  async match(k: string) { const v = this.map.get(k); return v && new Response(v.body, { status: v.status, headers: v.headers }); }
  async put(k: string, r: Response) { this.map.set(k, { body: await r.text(), headers: [...r.headers], status: r.status }); }
  async delete(k: string) { return this.map.delete(k); }
}
function world() {
  const cache = new FakeCache(); const jobs: Promise<unknown>[] = []; let clock = 1_800_000_000_000; let n = 0;
  let answer: (r: Request) => Response | Promise<Response> = () => html(`page ${++n}`);
  const render = vi.fn(async (r: Request) => answer(r));
  return {
    cache, render, tick: (ms: number) => { clock += ms; }, reply: (f: typeof answer) => { answer = f; },
    get: async (r: Request, version = "v1") => {
      const res = await servePage(r, { waitUntil: (p: Promise<unknown>) => { jobs.push(p); } }, version, render, cache as never, () => clock);
      const body = await res.text(); return { res, body };
    },
    idle: async () => { while (jobs.length) await jobs.shift(); },
  };
}
const html = (body: string, over: ResponseInit = {}) => new Response(body, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store", "set-cookie": "NEXT_LOCALE=en; Path=/", "x-frame-options": "DENY" }, ...over });

describe("which pages may be shared between visitors", () => {
  it("never the private ones", () => {
    for (const p of ["/en/order/MD-1001?t=secret", "/en/order/MD-1001/receipt", "/en/track", "/ar/track?number=MD-1001", "/en/admin", "/ar/admin/orders", "/api/health", "/api/a", "/auth/callback", "/", "/fr/shop", "/en/shop/extra"]) expect(pageKey(req(p), "v"), p).toBeNull();
  });
  it("never a form post, a search, or a signed-in member of staff", () => {
    expect(pageKey(req("/en/checkout", {}, "POST"), "v")).toBeNull();
    expect(pageKey(req("/en/shop?q=milk"), "v")).toBeNull();
    expect(pageKey(req("/en", { cookie: "a=1; sb-abc-auth-token.0=xyz" }), "v")).toBeNull();
    expect(pageKey(req("/en", { authorization: "Bearer x" }), "v")).toBeNull();
  });
  it("ad tags share one copy; language, filters, version and router state do not", () => {
    const k = (p: string, h = {}, v = "v") => pageKey(req(p, h), v)!.key;
    expect(k("/en/shop?fbclid=abc&utm_source=ig&page=2")).toBe(k("/en/shop?page=2&fbclid=zzz"));
    expect(new Set([k("/en"), k("/ar"), k("/en/shop"), k("/en/shop?page=2"), k("/en", {}, "v2"), k("/en", { rsc: "1" }), k("/en", { rsc: "1", "next-router-state-tree": "x" })]).size).toBe(7);
  });
});

describe("serving a page", () => {
  it("renders once for many visitors and never shares cookies", async () => {
    const w = world();
    const first = await w.get(req("/en?fbclid=1", { cookie: "_fbp=private" })); await w.idle();
    expect(w.render.mock.calls[0][0].headers.has("cookie")).toBe(false);
    expect(w.render.mock.calls[0][0].url).toBe(`${SITE}/en`);
    const second = await w.get(req("/en?fbclid=2"));
    expect([first.body, second.body]).toEqual(["page 1", "page 1"]);
    expect(w.render).toHaveBeenCalledTimes(1);
    expect(second.res.headers.get("x-frame-options")).toBe("DENY");
    expect(second.res.headers.get("cache-control")).toContain("private");
    expect(second.res.headers.getSetCookie()).toEqual(["NEXT_LOCALE=en; Path=/; SameSite=lax"]);
    expect((await w.get(req("/en", { cookie: "NEXT_LOCALE=en" }))).res.headers.getSetCookie()).toEqual([]);
    expect([...w.cache.map.values()][0].headers.some(([k]) => k === "set-cookie")).toBe(false);
  });
  it("after a minute: answers at once with the saved copy and refreshes it once", async () => {
    const w = world();
    await w.get(req("/en")); await w.idle(); w.tick(61_000);
    const rush = await Promise.all(Array.from({ length: 50 }, () => w.get(req("/en"))));
    expect(new Set(rush.map((r) => r.body))).toEqual(new Set(["page 1"]));
    await w.idle();
    expect(w.render).toHaveBeenCalledTimes(2);
    expect((await w.get(req("/en"))).body).toBe("page 2");
  });
  it("after a quiet spell the visitor gets a new page, not an old price", async () => {
    const w = world();
    await w.get(req("/en")); await w.idle(); w.tick(6 * 60_000);
    expect((await w.get(req("/en"))).body).toBe("page 2");
  });
  it("keeps the shop open with the saved copy when rendering fails", async () => {
    const w = world();
    await w.get(req("/en")); await w.idle(); w.tick(60 * 60_000);
    w.reply(() => html("broken", { status: 500 }));
    expect(await w.get(req("/en"))).toMatchObject({ body: "page 1", res: { status: 200 } });
    await w.idle(); w.tick(60 * 60_000);
    w.reply(() => { throw new Error("down"); });
    expect((await w.get(req("/en"))).body).toBe("page 1");
  });
  it("does not keep errors, redirects or a removed product", async () => {
    const w = world();
    for (const status of [500, 404]) { w.reply(() => html("x", { status })); expect((await w.get(req("/en/product/a"))).res.status).toBe(status); }
    w.reply(() => new Response(null, { status: 307, headers: { location: "/ar" } })); await w.get(req("/en/product/a"));
    await w.idle(); expect(w.cache.map.size).toBe(0);
    w.reply(() => html("product")); await w.get(req("/en/product/a")); await w.idle(); w.tick(61_000);
    w.reply(() => html("gone", { status: 404 })); await w.get(req("/en/product/a")); await w.idle();
    expect((await w.get(req("/en/product/a"))).res.status).toBe(404);
  });
});

describe("product photos", () => {
  const ID = "15360ae1-a58d-4b78-afbc-0225a0164b33"; const path = `/img/${ID}/${ID}-s.webp`;
  const serve = async (p: string, load: typeof fetch, cache = new FakeCache()) => { const jobs: Promise<unknown>[] = []; const r = await servePhoto(req(p), { waitUntil: (x: Promise<unknown>) => { jobs.push(x); } }, "https://db.test", cache as never, load); const body = await r.text(); await Promise.all(jobs); return { r, body, cache }; };
  it("reads storage once, then answers by itself", async () => {
    const load = vi.fn(async () => new Response("photo", { headers: { "content-type": "image/webp", "set-cookie": "x=1" } }));
    const a = await serve(path, load as never); const b = await serve(path, load as never, a.cache);
    expect([a.body, b.body]).toEqual(["photo", "photo"]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith(`https://db.test/storage/v1/object/public/product-images/${ID}/${ID}-s.webp`);
    expect(b.r.headers.get("cache-control")).toContain("immutable");
    expect(b.r.headers.has("set-cookie")).toBe(false);
  });
  it("cannot be used to reach anything else, and does not keep failures", async () => {
    const load = vi.fn(async () => new Response("<script>", { headers: { "content-type": "text/html" } }));
    for (const p of [`/img/../payment-proofs/${ID}/a.png`, `/img/${ID}/..%2f..%2fx.png`, `/img/${ID}/a.svg`, "/img/x.png"]) if (isPhotoPath(new URL(SITE + p).pathname)) expect((await serve(p, load as never)).r.status, p).toBe(404);
    expect(load).not.toHaveBeenCalled();
    const html = await serve(path, load as never); expect(html.r.status).toBe(404); expect(html.cache.map.size).toBe(0);
    expect((await serve(path, (async () => { throw new Error("down"); }) as never)).r.status).toBe(502);
  });
});
