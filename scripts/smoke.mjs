// Read-only health check of a deployed site: `npm run smoke` (live) or `npm run smoke -- http://localhost:3000`.
// It places no orders and changes nothing. Exit code 1 means something needs attention.
const BASE = (process.argv[2] ?? "https://melty-desserts.youssefmakboul53.workers.dev").replace(/\/$/, "");
const local = /\/\/(localhost|127\.0\.0\.1)/.test(BASE);
let failed = 0;
const check = (name, ok, extra = "") => { console.log(ok ? "  ok  " : "  FAIL", name, ok ? "" : extra); if (!ok) failed++; };
const get = (path, init = {}) => fetch(BASE + path, { redirect: "manual", ...init });

console.log(`Checking ${BASE}`);
const health = await get("/api/health");
const h = await health.json().catch(() => ({}));
check("health: app, sign-in service and database", health.status === 200 && h.status === "ok", JSON.stringify(h));

for (const locale of ["en", "ar"]) {
  for (const path of ["", "/shop", "/offers", "/about", "/contact", "/checkout", "/track", "/cart"]) {
    const res = await get(`/${locale}${path}`);
    const html = await res.text();
    const headings = (html.match(/<h1[\s>]/g) ?? []).length;
    const problems = [
      res.status !== 200 && `status ${res.status}`,
      !/<title>[^<]{3,}<\/title>/.test(html) && "no title",
      !/<meta name="description" content="[^"]{10,}"/.test(html) && "no description",
      !html.includes(`lang="${locale}"`) && "wrong language",
      !html.includes(`dir="${locale === "ar" ? "rtl" : "ltr"}"`) && "wrong direction",
      headings !== 1 && `${headings} main headings`,
      /<img(?![^>]*\balt=)[^>]*>/.test(html) && "picture without alt text",
    ].filter(Boolean);
    check(`/${locale}${path || " (home)"}`, problems.length === 0, problems.join(", "));
  }
}

const home = await get("/en");
const homeHtml = await home.text();
check("canonical link and social preview", /rel="canonical"/.test(homeHtml) && /property="og:image"/.test(homeHtml));
for (const name of ["strict-transport-security", "content-security-policy", "x-frame-options", "x-content-type-options", "referrer-policy"]) check(`header ${name}`, home.headers.has(name));
if (!local) {
  const plain = await fetch(BASE.replace("https:", "http:") + "/en", { redirect: "manual" });
  check("plain http is redirected to https", [301, 308].includes(plain.status), `status ${plain.status}`);
}
const sitemap = await (await get("/sitemap.xml")).text();
check("sitemap lists pages on this address", sitemap.includes("<urlset") && (local || sitemap.includes(BASE)));
check("robots.txt hides the admin", (await (await get("/robots.txt")).text()).includes("/admin"));

for (const path of ["/en/admin", "/en/admin/orders", "/ar/admin/storage"]) {
  const res = await get(path);
  check(`${path} needs a sign-in`, [307, 302].includes(res.status) && (res.headers.get("location") ?? "").includes("/admin/login"), `status ${res.status}`);
}
for (const path of ["/en/admin/orders/export", "/en/admin/reports/export", "/en/admin/analytics/export", "/en/admin/storage/cleanup/export"]) {
  check(`${path} refused when signed out`, [401, 403].includes((await get(path)).status));
}
check("webhook refuses a wrong verify token", (await get("/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=x&hub.challenge=1")).status === 403);
for (const path of ["/api/maintenance", "/api/whatsapp/process"]) {
  const res = await get(path, { method: "POST" });
  check(`${path} refuses callers without the secret`, [401, 503].includes(res.status), `status ${res.status}`);
  if (res.status === 503) console.log("  note  CRON_SECRET is not set, so scheduled jobs are off");
}
for (const path of ["/.env", "/.git/config"]) check(`${path} is not served`, (await get(path)).status === 404);

console.log(failed ? `\n${failed} problem(s) found.` : "\nAll checks passed.");
process.exitCode = failed ? 1 : 0;
