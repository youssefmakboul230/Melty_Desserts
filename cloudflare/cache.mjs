// Storefront page cache and product photo delivery, in front of the Next.js app.
//
// Why: rendering a page costs far more than the 10 ms of CPU a Workers Free request may use, so a rush of visitors made Cloudflare
// answer 503 / error 1102. Public pages are the same for everybody, so one render is shared by every visitor for a minute.
//
// Safe by default: only the paths listed in PUBLIC_PAGE are ever stored. Orders, tracking, admin, API calls and form posts never are.
// Visitors who carry a staff session always get a live page, so the owner sees an edit at once.

const FRESH_MS = 60_000; //              served as it is
const STALE_MS = 5 * 60_000; //          still served, while one request renders a new copy in the background
const KEEP_S = 24 * 60 * 60; //          kept only to have something to show if rendering fails
const CLAIM_MS = 15_000; //              how long one request owns the job of refreshing a page
const STAMP = "x-melty-rendered-at";

const PUBLIC_PAGE = /^\/(en|ar)(?:\/(?:shop|offers|best-sellers|new|about|contact|policies|cart|checkout|(?:product|category)\/[a-z0-9-]{1,100}))?$/;
/** The only query values that change a public page. Ad tags (fbclid, utm_*, gclid...) are different for every click and must not split the cache. */
const PAGE_PARAMS = ["category", "page", "sale", "sort", "type"];
/** A page fetched by the in-app router depends on these headers (Next.js lists them in `Vary`). */
const ROUTER_HEADERS = ["rsc", "next-router-state-tree", "next-router-prefetch", "next-router-segment-prefetch", "next-url"];

/** Which stored page answers this request? null = never store or serve from the cache. */
export function pageKey(request, version) {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const url = new URL(request.url);
  const page = PUBLIC_PAGE.exec(url.pathname);
  if (!page) return null;
  if (url.searchParams.has("q")) return null; //                                     free-text search: endless variants
  if (request.headers.has("authorization") || request.headers.has("next-action")) return null;
  if (/(?:^|;\s*)(?:sb-[^=;]*-auth-token|__prerender_bypass|__next_preview_data)/.test(request.headers.get("cookie") ?? "")) return null;
  const key = new URL(`https://page-cache.internal${url.pathname}`);
  key.searchParams.set("v", version);
  for (const name of PAGE_PARAMS) {
    const value = url.searchParams.get(name);
    if (value === null) continue;
    if (value.length > 80) return null;
    key.searchParams.set(name, value);
  }
  if (request.headers.has("rsc")) {
    key.searchParams.set("_rsc", url.searchParams.get("_rsc") ?? "");
    for (const name of ROUTER_HEADERS) key.searchParams.set(`h-${name}`, request.headers.get(name) ?? "");
    if (key.href.length > 8000) return null;
  }
  return { key: key.href, locale: page[1] };
}

const claims = new Map(); // key -> when the current refresh started (this instance only; the stored stamp covers the others)

function toVisitor(stored, request, locale, state) {
  const headers = new Headers(stored.headers);
  headers.delete(STAMP);
  headers.delete("set-cookie");
  headers.set("cache-control", "private, max-age=0, must-revalidate"); // browsers always ask again; only this Worker keeps copies
  headers.set("x-melty-cache", state);
  // The app remembers the language in a cookie. Cookies are never stored, so it is added per visitor here.
  if (!new RegExp(`(?:^|;\\s*)NEXT_LOCALE=${locale}(?:;|$)`).test(request.headers.get("cookie") ?? "")) headers.append("set-cookie", `NEXT_LOCALE=${locale}; Path=/; SameSite=lax`);
  return new Response(request.method === "HEAD" ? null : stored.body, { status: 200, headers });
}

function forStorage(response, at) {
  const headers = new Headers(response.headers);
  headers.delete("set-cookie");
  headers.delete("vary"); //                                                          every value that matters is in the key
  headers.set("cache-control", `public, max-age=${KEEP_S}`);
  headers.set(STAMP, String(at));
  return new Response(response.body, { status: 200, headers });
}

const storable = (response) => response.status === 200 && /^text\/(html|x-component)/.test(response.headers.get("content-type") ?? "");

/** Serves a public page from the cache, or renders and stores it. `render(request)` runs the Next.js app. */
export async function servePage(request, ctx, version, render, cache = caches.default, now = Date.now) {
  const found = pageKey(request, version);
  if (!found) return render(request);
  const { key, locale } = found;

  const renderAndStore = async () => {
    // Without the ad tags and cookies of whoever came first, and always as GET, so what is stored fits every visitor.
    const clean = new URL(request.url);
    for (const name of [...clean.searchParams.keys()]) if (!PAGE_PARAMS.includes(name) && name !== "_rsc") clean.searchParams.delete(name);
    const headers = new Headers(request.headers);
    headers.delete("cookie");
    const response = await render(new Request(clean, { method: "GET", headers, redirect: "manual" }));
    if (!storable(response)) return { response, stored: false };
    const [mine, theirs] = response.body.tee();
    ctx.waitUntil(cache.put(key, forStorage(new Response(theirs, response), now())).catch(() => {}).finally(() => claims.delete(key)));
    return { response: new Response(mine, response), stored: true };
  };

  const hit = await cache.match(key).catch(() => undefined);
  if (hit) {
    const age = now() - Number(hit.headers.get(STAMP) ?? 0);
    if (age < FRESH_MS) return toVisitor(hit, request, locale, "HIT");
    if (now() - (claims.get(key) ?? 0) < CLAIM_MS) return toVisitor(hit, request, locale, "STALE"); // somebody is already on it
    if (claims.size > 1000) claims.clear();
    claims.set(key, now());
    const [mine, claim] = hit.body.tee();
    const old = new Response(mine, hit);
    // Tell the other instances too: for CLAIM_MS this copy counts as fresh.
    const claimed = cache.put(key, forStorage(new Response(claim, hit), now() - FRESH_MS + CLAIM_MS)).catch(() => {});
    if (age < STALE_MS) {
      ctx.waitUntil(claimed.then(renderAndStore).then(async ({ response, stored }) => {
        await response.body?.cancel();
        if (!stored && response.status < 500) await cache.delete(key); //             the page was removed or moved: stop showing the copy
      }).catch((e) => console.error("page refresh failed", String(e?.message ?? e).slice(0, 200))));
      return toVisitor(old, request, locale, "STALE");
    }
    ctx.waitUntil(claimed);
    try {
      const { response, stored } = await renderAndStore();
      if (stored) { await old.body?.cancel(); return toVisitor(response, request, locale, "REFRESHED"); }
      if (response.status < 500) { await old.body?.cancel(); return response; } //     the page was removed or moved: say so
    } catch (e) {
      console.error("page render failed, serving the saved copy", String(e?.message ?? e).slice(0, 200));
    }
    return toVisitor(old, request, locale, "SAVED");
  }
  const { response, stored } = await renderAndStore();
  return stored ? toVisitor(response, request, locale, "MISS") : response;
}

// ---------------------------------------------------------------------------------------------------------------------
// Product photos: /img/<product>/<file>. Kept at Cloudflare's edge, so visitors do not use up Supabase's 5 GB monthly allowance.
// A photo never changes under the same name, so browsers may keep it for a year.
const PHOTO = /^\/img\/([0-9a-f-]{36}\/[0-9a-zA-Z_-]{1,80}\.(?:webp|png|jpe?g|avif))$/;

export const isPhotoPath = (pathname) => pathname.startsWith("/img/");

export async function servePhoto(request, ctx, supabaseUrl, cache = caches.default, load = fetch) {
  const url = new URL(request.url);
  const path = PHOTO.exec(url.pathname)?.[1];
  if (!path) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
  const key = `https://photo-cache.internal/${path}`;
  let photo = await cache.match(key).catch(() => undefined);
  if (!photo) {
    const source = await load(`${supabaseUrl}/storage/v1/object/public/product-images/${path}`).catch(() => null);
    const type = source?.headers.get("content-type") ?? "";
    if (!source?.ok || !/^image\/(webp|png|jpeg|avif)$/.test(type)) {
      await source?.body?.cancel();
      return new Response("Not found", { status: source && source.status < 500 ? 404 : 502, headers: { "cache-control": "no-store" } });
    }
    const headers = new Headers({ "content-type": type, "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" });
    for (const name of ["content-length", "etag"]) if (source.headers.has(name)) headers.set(name, source.headers.get(name));
    photo = new Response(source.body, { status: 200, headers });
    const copy = photo.clone();
    ctx.waitUntil(cache.put(key, copy).catch(() => {}));
  }
  return request.method === "HEAD" ? new Response(null, photo) : photo;
}
